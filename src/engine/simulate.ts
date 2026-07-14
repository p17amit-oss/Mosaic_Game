// Deterministic simulation engine (§4). Framework-free, no DOM imports.
// Runs `turns` discrete turns; per turn, in this exact order:
//   1. disturbances  2. production  3. demand & allocation  4. transfer
//   5. consumption / thresholds / overflow  6. converters  7. info packets
//   8. record TurnLog
//
// Converter latency (§4.6): input received on turn T converts into output that
// is added to the converter's OUTPUT store in step 6 of turn T. Because
// allocation (step 3) runs before receipt (step 4), that output is first
// available for outgoing allocation on turn T+1. Tests lock this behavior.

import { mulberry32, variantIndexForSeed } from './prng';
import {
  isPacketResource,
  type NodeDef,
  type NodeTurnLog,
  type NodeVisualState,
  type Objective,
  type ObjectiveResult,
  type OverflowEvent,
  type PacketEvent,
  type Plan,
  type PlanThread,
  type PuzzleDefinition,
  type SimResult,
  type TurnLog,
} from './types';

const MAX_HEALTH = 5;

interface NodeState {
  def: NodeDef;
  stored: number;
  outStored: number; // converters only
  health: number;
  online: boolean;
  shielded: boolean;
  belief: 'fact' | 'rumour' | null;
}

interface Delivery {
  threadId: string;
  toId: string;
  amount: number;
  arriveTurn: number;
}

interface PacketInTransit {
  threadId: string;
  toId: string;
  resource: 'fact' | 'rumour';
  arriveTurn: number;
}

interface HeldPacket {
  nodeId: string;
  resource: 'fact' | 'rumour';
  forwardTurn: number;
}

// ---------------------------------------------------------------------------
// Allocation (§4.3): requested flow per thread = capacity at level. If demand
// exceeds the stored amount, allocate proportionally weighted by level
// (weight = level): grant_i = floor(available * w_i / Σw), then distribute the
// remainder by largest fractional part; ties go to the higher level, then
// thread id order. Grants never exceed a thread's request.
// ---------------------------------------------------------------------------
export function allocate(
  available: number,
  threads: { id: string; level: number; request: number }[],
): Map<string, number> {
  const grants = new Map<string, number>();
  const totalRequested = threads.reduce((s, t) => s + t.request, 0);
  if (totalRequested <= available) {
    for (const t of threads) grants.set(t.id, t.request);
    return grants;
  }
  const totalWeight = threads.reduce((s, t) => s + t.level, 0);
  // Integer math: numerator = available * weight; fractional part compared via
  // the integer remainder (same denominator for every thread).
  const rows = threads.map((t) => {
    const num = available * t.level;
    return { ...t, grant: Math.min(t.request, Math.floor(num / totalWeight)), rem: num % totalWeight };
  });
  let leftover = available - rows.reduce((s, r) => s + r.grant, 0);
  const order = [...rows].sort(
    (a, b) => b.rem - a.rem || b.level - a.level || (a.id < b.id ? -1 : 1),
  );
  while (leftover > 0) {
    let gave = false;
    for (const r of order) {
      if (leftover <= 0) break;
      if (r.grant < r.request) {
        r.grant += 1;
        leftover -= 1;
        gave = true;
      }
    }
    if (!gave) break; // every thread is at its request; leftover stays stored
  }
  for (const r of rows) grants.set(r.id, r.grant);
  return grants;
}

// ---------------------------------------------------------------------------

export function simulate(puzzle: PuzzleDefinition, plan: Plan, seed: number): SimResult {
  const rng = mulberry32(seed);
  void rng; // variant selection uses variantIndexForSeed for testability

  const storm = puzzle.disturbances.find((d) => d.kind === 'storm');
  const variantIndex = storm ? variantIndexForSeed(seed, storm.variants.length) : 0;

  const nodes = new Map<string, NodeState>();
  for (const def of puzzle.nodes) {
    if (def.decorative) continue;
    nodes.set(def.id, {
      def,
      stored: def.kind === 'converter' ? 0 : def.initialStored ?? 0,
      outStored: def.kind === 'converter' ? def.initialStored ?? 0 : 0,
      health: def.health ?? MAX_HEALTH,
      online: true,
      shielded: plan.shields.includes(def.id),
      belief: null,
    });
  }

  const threads = plan.threads.filter((t) => t.active);
  const deliveries: Delivery[] = [];
  const packetsInTransit: PacketInTransit[] = [];
  const heldPackets: HeldPacket[] = [];
  const logs: TurnLog[] = [];
  const totalIntake = new Map<string, number>(); // for totalDelivered
  const intakeHistory = new Map<string, number[]>(); // per node, per turn

  const outgoingQuantityThreads = (nodeId: string): PlanThread[] =>
    threads
      .filter(
        (t) => t.sourceId === nodeId && !t.overflow && !isPacketResource(t.resource),
      )
      .sort((a, b) => (a.id < b.id ? -1 : 1));

  const outgoingInfoThreads = (nodeId: string): PlanThread[] =>
    threads
      .filter((t) => t.sourceId === nodeId && isPacketResource(t.resource))
      .sort((a, b) => (a.id < b.id ? -1 : 1));

  for (let turn = 1; turn <= puzzle.turns; turn++) {
    const log: TurnLog = {
      turn,
      surgeActive: false,
      nodes: {},
      threads: {},
      disturbances: [],
      overflowEvents: [],
      packetEvents: [],
    };
    for (const t of threads) log.threads[t.id] = { granted: 0, delivered: 0 };

    const damagedThisTurn = new Map<string, { deficit: boolean; stressed: boolean; flooded: boolean; stormHit: boolean }>();
    const flag = (id: string) => {
      let f = damagedThisTurn.get(id);
      if (!f) {
        f = { deficit: false, stressed: false, flooded: false, stormHit: false };
        damagedThisTurn.set(id, f);
      }
      return f;
    };

    // -- 1. Disturbances -----------------------------------------------------
    let surgeFactorFor = (nodeId: string): number => 1;
    let surgeActive = false;
    for (const d of puzzle.disturbances) {
      const inWindow = turn >= d.triggerTurn && turn < d.triggerTurn + d.durationTurns;
      if (d.kind === 'storm' && turn === d.triggerTurn) {
        const affected = d.variants[variantIndex].affectedNodeIds;
        log.disturbances.push({ id: d.id, kind: 'storm', affected });
        for (const id of affected) {
          const n = nodes.get(id);
          if (!n || !n.online) continue;
          flag(id).stormHit = true;
          if (n.shielded) {
            n.health = Math.max(0, n.health - 1); // shielded hit: −1, stays online
          } else {
            n.health = 0; // unshielded hit: permanently offline
            n.online = false;
          }
        }
      }
      if (d.kind === 'flood-surge' && inWindow) {
        surgeActive = true;
        log.disturbances.push({ id: d.id, kind: 'flood-surge', affected: d.surgeSourceIds ?? [] });
        const factor = d.surgeFactor ?? 1;
        const ids = new Set(d.surgeSourceIds ?? []);
        const prev = surgeFactorFor;
        surgeFactorFor = (nodeId) => (ids.has(nodeId) ? factor : prev(nodeId));
      }
    }
    log.surgeActive = surgeActive;

    // -- 2. Production (and packet emission) ---------------------------------
    for (const n of nodes.values()) {
      if (!n.online || n.def.kind !== 'source') continue;
      const prod = n.def.productionPerTurn ?? 0;
      if (prod <= 0) continue;
      if (isPacketResource(n.def.resource ?? 'water')) {
        // Packet sources emit 1 packet per turn along every outgoing info thread.
        const res = n.def.resource as 'fact' | 'rumour';
        log.packetEvents.push({ kind: 'emit', nodeId: n.def.id, resource: res });
        for (const t of outgoingInfoThreads(n.def.id)) {
          packetsInTransit.push({
            threadId: t.id,
            toId: t.destinationId,
            resource: res,
            arriveTurn: turn + t.delayTurns,
          });
        }
      } else {
        const amount = Math.round(prod * surgeFactorFor(n.def.id));
        const cap = n.def.storageCapacity ?? Infinity;
        n.stored = Math.min(cap, n.stored + amount);
      }
    }

    // -- 3. Demand and allocation --------------------------------------------
    const grantsByThread = new Map<string, number>();
    const sortedNodeIds = [...nodes.keys()].sort();
    for (const nodeId of sortedNodeIds) {
      const n = nodes.get(nodeId)!;
      if (!n.online) continue;
      const outs = outgoingQuantityThreads(nodeId).filter((t) => nodes.get(t.destinationId));
      if (outs.length === 0) continue;
      const available = n.def.kind === 'converter' ? n.outStored : n.stored;
      const grants = allocate(
        Math.max(0, Math.floor(available)),
        outs.map((t) => ({ id: t.id, level: t.level, request: t.capacityPerLevel[t.level - 1] })),
      );
      for (const [id, g] of grants) grantsByThread.set(id, g);
    }

    // -- 4. Transfer -----------------------------------------------------------
    for (const t of threads) {
      const g = grantsByThread.get(t.id) ?? 0;
      if (g <= 0) continue;
      const src = nodes.get(t.sourceId)!;
      if (src.def.kind === 'converter') src.outStored -= g;
      else src.stored -= g;
      log.threads[t.id].granted = g;
      const amount = Math.max(0, g - t.lossPerTurn * t.delayTurns);
      deliveries.push({ threadId: t.id, toId: t.destinationId, amount, arriveTurn: turn + t.delayTurns });
    }

    // Deliveries arriving this turn (delay 0 = same turn).
    const intakeByNode = new Map<string, number>();
    for (let i = deliveries.length - 1; i >= 0; i--) {
      const d = deliveries[i];
      if (d.arriveTurn !== turn) continue;
      deliveries.splice(i, 1);
      const dest = nodes.get(d.toId);
      if (!dest || !dest.online) continue; // deliveries to offline nodes are lost
      intakeByNode.set(d.toId, (intakeByNode.get(d.toId) ?? 0) + d.amount);
      log.threads[d.threadId].delivered += d.amount;
    }

    // -- 5. Consumption, thresholds, overflow ----------------------------------
    // Pass A: every node settles its own store and routes structural overflow.
    const overflowTransfers: { fromId: string; toId: string; amount: number }[] = [];
    for (const nodeId of sortedNodeIds) {
      const n = nodes.get(nodeId)!;
      if (!n.online) continue;
      const intake = intakeByNode.get(nodeId) ?? 0;
      totalIntake.set(nodeId, (totalIntake.get(nodeId) ?? 0) + intake);
      if (!intakeHistory.has(nodeId)) intakeHistory.set(nodeId, []);
      intakeHistory.get(nodeId)!.push(intake);

      if (n.def.kind !== 'converter') n.stored += intake; // converters convert input, never store it
      const consumed = Math.min(n.def.consumptionPerTurn ?? 0, n.stored);
      n.stored -= consumed;

      if (n.def.minIntakePerTurn !== undefined && intake < n.def.minIntakePerTurn) {
        n.health = Math.max(0, n.health - 1);
        flag(nodeId).deficit = true;
      }
      if (n.def.maxTolerancePerTurn !== undefined && intake > n.def.maxTolerancePerTurn) {
        n.health = Math.max(0, n.health - 1);
        flag(nodeId).stressed = true;
      }

      const cap = n.def.storageCapacity ?? Infinity;
      let overflowAmount = Math.max(0, n.stored - cap);
      if (overflowAmount > 0) {
        n.stored = cap;
        const route = threads.find((t) => t.sourceId === nodeId && t.overflow);
        if (route && nodes.get(route.destinationId)) {
          const routed = Math.min(overflowAmount, route.capacityPerLevel[route.level - 1]);
          overflowTransfers.push({ fromId: nodeId, toId: route.destinationId, amount: routed });
          log.threads[route.id].granted += routed;
          log.threads[route.id].delivered += routed;
          log.overflowEvents.push({ fromId: nodeId, toId: route.destinationId, amount: routed, spilled: overflowAmount - routed });
        } else if (n.def.overflowTargetId && nodes.get(n.def.overflowTargetId)) {
          overflowTransfers.push({ fromId: nodeId, toId: n.def.overflowTargetId, amount: overflowAmount });
          log.overflowEvents.push({ fromId: nodeId, toId: n.def.overflowTargetId, amount: overflowAmount, spilled: 0 });
        } else {
          log.overflowEvents.push({ fromId: nodeId, toId: null, amount: overflowAmount, spilled: overflowAmount });
        }
      }
    }

    // Pass B: overflow lands on its receivers this same turn.
    const overflowInByNode = new Map<string, number>();
    for (const tr of overflowTransfers) {
      const recv = nodes.get(tr.toId);
      if (!recv || !recv.online) continue;
      overflowInByNode.set(tr.toId, (overflowInByNode.get(tr.toId) ?? 0) + tr.amount);
      if (recv.def.kind === 'store') {
        const cap = recv.def.storageCapacity ?? Infinity;
        recv.stored = Math.min(cap, recv.stored + tr.amount);
      } else if (!recv.shielded) {
        // Receiving overflow harms any non-store node: −1 health that turn,
        // −2 during a flood-surge window. A shield sheds the flood entirely.
        recv.health = Math.max(0, recv.health - (surgeActive ? 2 : 1));
        flag(tr.toId).flooded = true;
        flag(tr.toId).stressed = true;
      }
    }

    // Health 0 → permanently offline.
    for (const n of nodes.values()) {
      if (n.online && n.health <= 0) n.online = false;
    }

    // -- 6. Converters ----------------------------------------------------------
    for (const n of nodes.values()) {
      if (!n.online || n.def.kind !== 'converter' || !n.def.convert) continue;
      const intake = intakeByNode.get(n.def.id) ?? 0;
      if (intake > 0) {
        const outCap = n.def.storageCapacity ?? Infinity;
        n.outStored = Math.min(outCap, n.outStored + Math.floor(intake * n.def.convert.ratio));
      }
    }

    // -- 7. Information packets --------------------------------------------------
    // Arrivals first (facts sorted ahead of rumours so same-turn ties go to fact),
    // then relays whose hold expired this turn forward everything they hold.
    const arrivals: PacketInTransit[] = [];
    for (let i = packetsInTransit.length - 1; i >= 0; i--) {
      if (packetsInTransit[i].arriveTurn === turn) arrivals.push(packetsInTransit.splice(i, 1)[0]);
    }
    arrivals.sort((a, b) =>
      a.resource === b.resource ? (a.threadId < b.threadId ? -1 : 1) : a.resource === 'fact' ? -1 : 1,
    );
    for (const p of arrivals) {
      const dest = nodes.get(p.toId);
      if (!dest || !dest.online) {
        log.packetEvents.push({ kind: 'lost', nodeId: p.toId, resource: p.resource, threadId: p.threadId });
        continue;
      }
      log.packetEvents.push({ kind: 'arrive', nodeId: p.toId, resource: p.resource, threadId: p.threadId });
      if (dest.def.verifier && p.resource === 'rumour') {
        log.packetEvents.push({ kind: 'absorb', nodeId: p.toId, resource: 'rumour' });
        continue; // absorbed permanently
      }
      if (dest.def.kind === 'sink') {
        if (dest.belief === null) {
          dest.belief = p.resource;
          log.packetEvents.push({ kind: 'believe', nodeId: p.toId, resource: p.resource });
        }
        continue;
      }
      if (dest.def.relayDelay !== undefined) {
        heldPackets.push({ nodeId: p.toId, resource: p.resource, forwardTurn: turn + dest.def.relayDelay });
      }
    }
    for (let i = heldPackets.length - 1; i >= 0; i--) {
      const h = heldPackets[i];
      if (h.forwardTurn !== turn) continue;
      heldPackets.splice(i, 1);
      const relay = nodes.get(h.nodeId);
      if (!relay || !relay.online) continue;
      for (const t of outgoingInfoThreads(h.nodeId)) {
        log.packetEvents.push({ kind: 'forward', nodeId: h.nodeId, resource: h.resource, threadId: t.id });
        packetsInTransit.push({
          threadId: t.id,
          toId: t.destinationId,
          resource: h.resource,
          arriveTurn: turn + t.delayTurns,
        });
      }
    }

    // -- 8. Record TurnLog ---------------------------------------------------------
    for (const nodeId of sortedNodeIds) {
      const n = nodes.get(nodeId)!;
      const f = damagedThisTurn.get(nodeId) ?? { deficit: false, stressed: false, flooded: false, stormHit: false };
      const intake = intakeByNode.get(nodeId) ?? 0;
      const outflow = outgoingQuantityThreads(nodeId).reduce(
        (s, t) => s + (grantsByThread.get(t.id) ?? 0),
        0,
      );
      const supplied = suppliedThisTurn(n.def, intake);
      log.nodes[nodeId] = {
        stored: n.stored,
        outStored: n.def.kind === 'converter' ? n.outStored : undefined,
        intake,
        overflowIn: overflowInByNode.get(nodeId) ?? 0,
        outflow,
        health: n.health,
        online: n.online,
        deficit: f.deficit,
        stressed: f.stressed,
        flooded: f.flooded,
        stormHit: f.stormHit,
        belief: n.belief,
        supplied,
        state: visualState(n, f, intake, supplied),
      };
    }
    logs.push(log);
  }

  // -- Objective evaluation from the TurnLog --------------------------------------
  const objectiveResults = puzzle.objectives.map((o) =>
    evaluateObjective(o, puzzle, logs, intakeHistory, totalIntake, nodes),
  );
  const success = objectiveResults.filter((r) => r.objective.mandatory).every((r) => r.met);
  const firstFailed = objectiveResults.find((r) => r.objective.mandatory && !r.met);
  const headline = success ? puzzle.successHeadline : firstFailed!.objective.failureHeadline;

  return {
    seed,
    variantIndex,
    logs,
    objectiveResults,
    success,
    headline,
    descriptorLines: describeResults(puzzle, logs, intakeHistory, totalIntake),
  };
}

function suppliedThisTurn(def: NodeDef, intake: number): boolean {
  if (def.kind === 'source' || def.kind === 'store' || def.decorative) return true;
  if (def.minIntakePerTurn !== undefined) return intake >= def.minIntakePerTurn;
  return intake > 0;
}

function visualState(
  n: NodeState,
  f: { deficit: boolean; stressed: boolean; flooded: boolean; stormHit: boolean },
  intake: number,
  supplied: boolean,
): NodeVisualState {
  if (!n.online) return 'offline';
  if (n.health <= 1) return 'failing';
  if (f.deficit || f.stressed || f.flooded || f.stormHit) return 'stressed';
  if (supplied && n.health >= 4 && (n.def.kind !== 'consumer' || intake >= (n.def.minIntakePerTurn ?? 0))) {
    return 'thriving';
  }
  return 'stable';
}

// ---------------------------------------------------------------------------

function evaluateObjective(
  objective: Objective,
  puzzle: PuzzleDefinition,
  logs: TurnLog[],
  intakeHistory: Map<string, number[]>,
  totalIntake: Map<string, number>,
  nodes: Map<string, NodeState>,
): ObjectiveResult {
  const last = logs[logs.length - 1];
  const perTarget: Record<string, number | string | boolean> = {};
  const compare = (v: number): boolean =>
    objective.comparator === '>='
      ? v >= (objective.value as number)
      : objective.comparator === '<='
        ? v <= (objective.value as number)
        : v === (objective.value as number);

  const countTurns = (targetId: string): number => {
    const [from, to] = objective.window ?? [1, puzzle.turns];
    const hist = intakeHistory.get(targetId) ?? [];
    let count = 0;
    for (let turn = from; turn <= to; turn++) {
      if ((hist[turn - 1] ?? 0) >= (objective.threshold ?? 1)) count++;
    }
    return count;
  };

  let met = true;
  switch (objective.metric) {
    case 'storedAtEnd':
      for (const id of objective.targetIds) {
        const v = last.nodes[id].stored;
        perTarget[id] = v;
        met = met && compare(v);
      }
      break;
    case 'healthAtEnd':
      for (const id of objective.targetIds) {
        const v = last.nodes[id].health;
        perTarget[id] = v;
        met = met && compare(v);
      }
      break;
    case 'intakeTurns':
    case 'openTurnsInWindow':
      for (const id of objective.targetIds) {
        const v = countTurns(id);
        perTarget[id] = v;
        met = met && compare(v);
      }
      break;
    case 'totalDelivered':
      for (const id of objective.targetIds) {
        const v = totalIntake.get(id) ?? 0;
        perTarget[id] = v;
        met = met && compare(v);
      }
      break;
    case 'beliefIs':
      for (const id of objective.targetIds) {
        const belief = nodes.get(id)?.belief ?? null;
        perTarget[id] = belief ?? 'none';
        met = met && belief === objective.value;
      }
      break;
    case 'operationalCount': {
      let count = 0;
      for (const id of objective.targetIds) {
        const nl = last.nodes[id];
        const operational = nl.health >= 2 && nl.supplied && nl.online;
        perTarget[id] = operational;
        if (operational) count++;
      }
      met = compare(count);
      break;
    }
  }
  return { objective, met, perTarget };
}

// ---------------------------------------------------------------------------

function describeResults(
  puzzle: PuzzleDefinition,
  logs: TurnLog[],
  intakeHistory: Map<string, number[]>,
  totalIntake: Map<string, number>,
): { label: string; word: string }[] {
  const last = logs[logs.length - 1];
  const lines: { label: string; word: string }[] = [];
  for (const d of puzzle.resultDescriptors) {
    if (d.kind === 'belief') {
      const belief = last.nodes[d.targetId]?.belief ?? null;
      const words = d.beliefWords ?? { fact: 'The fact', rumour: 'The rumour', none: 'Nothing yet' };
      lines.push({ label: d.label, word: belief === null ? words.none : words[belief] });
      continue;
    }
    let value = 0;
    const hist = intakeHistory.get(d.targetId) ?? [];
    switch (d.metric) {
      case 'storedAtEnd':
        value = last.nodes[d.targetId].stored;
        break;
      case 'healthAtEnd':
        value = last.nodes[d.targetId].health;
        break;
      case 'avgIntake':
        value = hist.length ? hist.reduce((s, v) => s + v, 0) / hist.length : 0;
        break;
      case 'totalDelivered':
        value = totalIntake.get(d.targetId) ?? 0;
        break;
      case 'openTurns':
      case 'intakeTurns': {
        const [from, to] = d.window ?? [1, puzzle.turns];
        for (let turn = from; turn <= to; turn++) {
          if ((hist[turn - 1] ?? 0) >= (d.threshold ?? 1)) value++;
        }
        break;
      }
    }
    const range = (d.ranges ?? []).find((r) => value >= r.min && value <= r.max);
    if (range) lines.push({ label: d.label, word: range.word });
  }
  return lines;
}

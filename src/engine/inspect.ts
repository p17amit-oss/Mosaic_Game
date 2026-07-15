// Read-only "inspect" affordance: derives a one-line qualitative state for a
// node or thread from the plan's current values, before any simulation runs.
// Pure, framework-free. Never surfaces raw numbers — every branch below
// returns a fixed phrase, so no interpolated quantity can leak into the copy.
//
// The flow model reuses `allocate` from simulate.ts (§4.3) so the reading a
// player sees here matches exactly what Run will do: a memoized, one-pass
// projection of "if this plan ran right now," walking the thread graph from
// sources outward. Puzzle graphs are DAGs; a defensive zero-seed guards any
// accidental cycle.

import { allocate } from './simulate';
import {
  isPacketResource,
  type NodeDef,
  type Plan,
  type PlanThread,
  type PuzzleDefinition,
} from './types';

function quantityThreadsFrom(plan: Plan, nodeId: string): PlanThread[] {
  return plan.threads
    .filter((t) => t.active && t.sourceId === nodeId && !t.overflow && !isPacketResource(t.resource))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

function quantityThreadsInto(plan: Plan, nodeId: string): PlanThread[] {
  return plan.threads.filter(
    (t) => t.active && t.destinationId === nodeId && !t.overflow && !isPacketResource(t.resource),
  );
}

interface FlowModel {
  available: (nodeId: string) => number;
  grants: (nodeId: string) => Map<string, number>;
  grantOf: (threadId: string) => number;
}

function buildFlowModel(puzzle: PuzzleDefinition, plan: Plan): FlowModel {
  const nodeById = new Map(puzzle.nodes.map((n) => [n.id, n]));
  const threadById = new Map(plan.threads.map((t) => [t.id, t]));
  const availableMemo = new Map<string, number>();
  const grantsMemo = new Map<string, Map<string, number>>();

  function available(nodeId: string): number {
    if (availableMemo.has(nodeId)) return availableMemo.get(nodeId)!;
    availableMemo.set(nodeId, 0); // cycle guard: DAGs only, but never hang
    const def = nodeById.get(nodeId);
    let value = 0;
    if (def && !def.decorative) {
      if (def.kind === 'source') {
        value = isPacketResource(def.resource ?? 'water') ? 0 : def.productionPerTurn ?? 0;
      } else {
        const incomingSum = quantityThreadsInto(plan, nodeId).reduce((s, t) => s + grantOf(t.id), 0);
        value =
          def.kind === 'converter'
            ? Math.floor(incomingSum * (def.convert?.ratio ?? 1))
            : (def.initialStored ?? 0) + incomingSum;
      }
    }
    availableMemo.set(nodeId, value);
    return value;
  }

  function grants(nodeId: string): Map<string, number> {
    if (grantsMemo.has(nodeId)) return grantsMemo.get(nodeId)!;
    const outs = quantityThreadsFrom(plan, nodeId);
    const avail = Math.max(0, Math.floor(available(nodeId)));
    const g = allocate(
      avail,
      outs.map((t) => ({ id: t.id, level: t.level, request: t.capacityPerLevel[t.level - 1] })),
    );
    grantsMemo.set(nodeId, g);
    return g;
  }

  function grantOf(threadId: string): number {
    const t = threadById.get(threadId);
    if (!t) return 0;
    return grants(t.sourceId).get(threadId) ?? 0;
  }

  return { available, grants, grantOf };
}

function ratio(n: number, d: number): number {
  return d > 0 ? n / d : 0;
}

function threadReading(thread: PlanThread, model: FlowModel): string {
  if (isPacketResource(thread.resource)) {
    return thread.delayTurns > 0
      ? 'Holds what it carries briefly before passing it on.'
      : 'Passes along whatever it carries, right away.';
  }
  const request = thread.capacityPerLevel[thread.level - 1];
  const grant = model.grantOf(thread.id);
  const srcAvail = Math.max(0, Math.floor(model.available(thread.sourceId)));
  const srcGrants = model.grants(thread.sourceId);
  let srcTotalGranted = 0;
  for (const v of srcGrants.values()) srcTotalGranted += v;
  const leftover = srcAvail - srcTotalGranted;

  if (grant <= 0) return 'Not carrying anything right now.';
  if (grant < request) return "Running under capacity — the source can't fill it.";
  return leftover > 0
    ? 'Well within limits; the source has more to give.'
    : 'At full stretch — the source has nothing left over.';
}

function nodeReading(plan: Plan, node: NodeDef, model: FlowModel): string {
  if (node.decorative) return 'Not part of the flow.';
  const packet = isPacketResource(node.resource ?? 'water');

  if (packet) {
    if (node.kind === 'source') return 'Sending a new signal out every turn.';
    if (node.kind === 'sink') return 'Will believe whichever message arrives first.';
    if (node.verifier) return "Anything untrustworthy stops here.";
    return node.relayDelay
      ? 'Passes along whatever it hears, after a short pause.'
      : 'Passes along whatever it hears, right away.';
  }

  const incoming = quantityThreadsInto(plan, node.id).reduce((s, t) => s + model.grantOf(t.id), 0);

  switch (node.kind) {
    case 'source': {
      const totalRequested = quantityThreadsFrom(plan, node.id).reduce(
        (s, t) => s + t.capacityPerLevel[t.level - 1],
        0,
      );
      const production = node.productionPerTurn ?? 0;
      if (totalRequested === 0) return 'Not sending anywhere yet.';
      if (totalRequested > production) return 'Oversubscribed — asked for more than it makes.';
      if (totalRequested === production) return 'Fully tapped — every drop is already spoken for.';
      return ratio(totalRequested, production) < 0.5
        ? 'Mostly idle; most of its output goes unused.'
        : "Comfortably supplying what's asked.";
    }
    case 'converter': {
      const maxIncoming = quantityThreadsInto(plan, node.id).reduce(
        (s, t) => s + t.capacityPerLevel[t.capacityPerLevel.length - 1],
        0,
      );
      if (maxIncoming === 0) return 'Not receiving anything to convert.';
      const util = ratio(incoming, maxIncoming);
      if (util >= 0.85) return 'Near capacity.';
      if (util < 0.4) return 'Mostly idle.';
      return 'Running steadily.';
    }
    case 'store':
    case 'junction': {
      const cap = node.storageCapacity;
      if (!cap) return incoming > 0 ? 'Receiving a steady flow.' : 'Nothing arriving right now.';
      const fill = ratio(node.initialStored ?? 0, cap);
      if (fill >= 0.85) return 'Nearly full.';
      if (fill <= 0.15) return 'Mostly empty.';
      return 'Filling steadily.';
    }
    case 'consumer': {
      const min = node.minIntakePerTurn;
      const max = node.maxTolerancePerTurn;
      if (max !== undefined && incoming > max) return "Overwhelmed by what's arriving.";
      if (max !== undefined && ratio(incoming, max) >= 0.85) return 'Near capacity.';
      if (min !== undefined && incoming < min) return 'Falling short of what it needs.';
      if (min !== undefined && incoming === min) return 'Just enough to get by.';
      return 'Well within limits.';
    }
    case 'relay': {
      const max = node.maxTolerancePerTurn;
      if (max === undefined) return incoming > 0 ? 'Passing its load straight through.' : 'Nothing moving through it yet.';
      if (incoming > max) return "Overwhelmed by what's arriving.";
      if (ratio(incoming, max) >= 0.85) return 'Near capacity.';
      return 'Well within limits.';
    }
    case 'sink':
      if (incoming <= 0) return 'Nothing reaching it yet.';
      return incoming <= 1 ? 'Just a trickle arriving.' : 'A steady stream arriving.';
    default:
      return 'Steady.';
  }
}

/** One-line qualitative state for a node, derived from the plan alone (no simulation). */
export function inspectNode(puzzle: PuzzleDefinition, plan: Plan, nodeId: string): string {
  const node = puzzle.nodes.find((n) => n.id === nodeId);
  if (!node) return '';
  return nodeReading(plan, node, buildFlowModel(puzzle, plan));
}

/** One-line qualitative state for a thread, derived from the plan alone (no simulation). */
export function inspectThread(puzzle: PuzzleDefinition, plan: Plan, threadId: string): string {
  const thread = plan.threads.find((t) => t.id === threadId);
  if (!thread) return '';
  return threadReading(thread, buildFlowModel(puzzle, plan));
}

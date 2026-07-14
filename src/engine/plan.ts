// Plan editing: the only mutations the four tools can make.
// Pure functions returning a new Plan (or null when the edit is illegal).

import type { AllowedConnection, Plan, PlanThread, PuzzleDefinition } from './types';

export function initialPlan(puzzle: PuzzleDefinition): Plan {
  return {
    threads: puzzle.threads.map((t) => ({
      id: t.id,
      sourceId: t.sourceId,
      destinationId: t.destinationId,
      resource: t.resource,
      capacityPerLevel: [...t.capacityPerLevel],
      level: t.level,
      delayTurns: t.delayTurns,
      lossPerTurn: t.lossPerTurn,
      editable: t.editable,
      strengthenable: t.strengthenable,
      locked: !!t.locked,
      overflow: !!t.overflow,
      active: t.active,
      created: false,
    })),
    shields: [],
  };
}

export function clonePlan(plan: Plan): Plan {
  return {
    threads: plan.threads.map((t) => ({ ...t, capacityPerLevel: [...t.capacityPerLevel] })),
    shields: [...plan.shields],
  };
}

function hasActiveThread(plan: Plan, sourceId: string, destinationId: string): boolean {
  return plan.threads.some(
    (t) => t.active && t.sourceId === sourceId && t.destinationId === destinationId,
  );
}

/** Node ids a new Connect drag from `sourceId` may legally land on. */
export function legalConnectTargets(puzzle: PuzzleDefinition, plan: Plan, sourceId: string): string[] {
  return puzzle.allowedConnections
    .filter((c) => c.sourceId === sourceId && !hasActiveThread(plan, c.sourceId, c.destinationId))
    .map((c) => c.destinationId);
}

/** Whether a node offers a connect handle at all. */
export function canStartConnect(puzzle: PuzzleDefinition, plan: Plan, sourceId: string): boolean {
  return puzzle.tools.includes('connect') && legalConnectTargets(puzzle, plan, sourceId).length > 0;
}

export function applyConnect(
  puzzle: PuzzleDefinition,
  plan: Plan,
  sourceId: string,
  destinationId: string,
): Plan | null {
  if (!puzzle.tools.includes('connect')) return null;
  const allowed = puzzle.allowedConnections.find(
    (c) => c.sourceId === sourceId && c.destinationId === destinationId,
  );
  if (!allowed || hasActiveThread(plan, sourceId, destinationId)) return null;
  const next = clonePlan(plan);
  next.threads.push(threadFromAllowed(allowed));
  return next;
}

function threadFromAllowed(c: AllowedConnection): PlanThread {
  return {
    id: `c-${c.sourceId}-${c.destinationId}`,
    sourceId: c.sourceId,
    destinationId: c.destinationId,
    resource: c.resource,
    capacityPerLevel: [...c.capacityPerLevel],
    level: 1,
    delayTurns: c.delayTurns ?? 0,
    lossPerTurn: 0,
    editable: true,
    strengthenable: false,
    locked: false,
    overflow: false,
    active: true,
    created: true,
  };
}

/** Node ids an existing editable thread may be redirected to (original destination included). */
export function legalRedirectTargets(puzzle: PuzzleDefinition, plan: Plan, threadId: string): string[] {
  const thread = plan.threads.find((t) => t.id === threadId);
  if (!thread || !thread.editable || thread.locked || !thread.active) return [];
  const targets = new Set<string>();
  for (const c of puzzle.allowedConnections) {
    if (c.sourceId === thread.sourceId && c.resource === thread.resource) {
      targets.add(c.destinationId);
    }
  }
  const original = puzzle.threads.find((t) => t.id === threadId);
  if (original) targets.add(original.destinationId);
  targets.delete(thread.destinationId); // current destination is not a "move"
  // Parallel threads to one destination are allowed when redirecting — P6's
  // intended solution points both of Lumo's threads at Nara.
  return [...targets];
}

export function applyRedirect(
  puzzle: PuzzleDefinition,
  plan: Plan,
  threadId: string,
  newDestinationId: string,
): Plan | null {
  if (!puzzle.tools.includes('redirect')) return null;
  if (!legalRedirectTargets(puzzle, plan, threadId).includes(newDestinationId)) return null;
  const next = clonePlan(plan);
  const thread = next.threads.find((t) => t.id === threadId)!;
  thread.destinationId = newDestinationId;
  return next;
}

export function applyStrengthen(
  puzzle: PuzzleDefinition,
  plan: Plan,
  threadId: string,
  level: 1 | 2 | 3,
): Plan | null {
  if (!puzzle.tools.includes('strengthen')) return null;
  const thread = plan.threads.find((t) => t.id === threadId);
  if (!thread || !thread.strengthenable || !thread.active) return null;
  if (level < 1 || level > thread.capacityPerLevel.length) return null;
  if (thread.level === level) return null;
  const next = clonePlan(plan);
  next.threads.find((t) => t.id === threadId)!.level = level;
  return next;
}

export function applyShield(
  puzzle: PuzzleDefinition,
  plan: Plan,
  nodeId: string,
  on: boolean,
): Plan | null {
  if (!puzzle.tools.includes('protect')) return null;
  const node = puzzle.nodes.find((n) => n.id === nodeId);
  if (!node?.shieldable) return null;
  const has = plan.shields.includes(nodeId);
  if (on === has) return null;
  if (on && plan.shields.length >= puzzle.shieldsAvailable) return null;
  const next = clonePlan(plan);
  next.shields = on ? [...next.shields, nodeId] : next.shields.filter((id) => id !== nodeId);
  return next;
}

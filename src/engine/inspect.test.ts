// Headless proof for the "inspect" affordance (§ inspect brief): a player
// must be able to reason about Puzzle 4's three strengthen outcomes from the
// qualitative readouts alone, before ever pressing Run. This file is the
// durable, automated form of that hand-verification, plus a regression guard
// that no inspect readout — for any gated puzzle — ever contains a digit or
// a banned word.

import { describe, expect, it } from 'vitest';
import { inspectNode, inspectThread } from './inspect';
import { applyConnect, applyRedirect, applyShield, applyStrengthen, initialPlan } from './plan';
import { BANNED_WORDS } from '../ui/strings';
import { p4 } from '../puzzles/p4';
import { p5 } from '../puzzles/p5';
import { p6 } from '../puzzles/p6';
import { p7 } from '../puzzles/p7';
import { p8 } from '../puzzles/p8';
import type { Plan, PuzzleDefinition } from './types';

function strengthen(puzzle: PuzzleDefinition, plan: Plan, threadId: string, level: 1 | 2 | 3): Plan {
  const next = applyStrengthen(puzzle, plan, threadId, level);
  if (!next) throw new Error(`illegal strengthen ${threadId}->L${level}`);
  return next;
}
function connect(puzzle: PuzzleDefinition, plan: Plan, s: string, d: string): Plan {
  const next = applyConnect(puzzle, plan, s, d);
  if (!next) throw new Error(`illegal connect ${s}->${d}`);
  return next;
}
function redirect(puzzle: PuzzleDefinition, plan: Plan, threadId: string, d: string): Plan {
  const next = applyRedirect(puzzle, plan, threadId, d);
  if (!next) throw new Error(`illegal redirect ${threadId}->${d}`);
  return next;
}
function shield(puzzle: PuzzleDefinition, plan: Plan, nodeId: string): Plan {
  const next = applyShield(puzzle, plan, nodeId, true);
  if (!next) throw new Error(`illegal shield ${nodeId}`);
  return next;
}

function p4At(level: 1 | 2 | 3): Plan {
  const base = initialPlan(p4);
  return level === 1 ? base : strengthen(p4, base, 't-river-mill', level);
}

describe('inspect — Puzzle 4, three strengthen outcomes reasoned pre-Run', () => {
  it('L1: the village reads as short, the wetland as comfortable, both river threads maxed', () => {
    const plan = p4At(1);
    expect(inspectNode(p4, plan, 'village')).toBe('Falling short of what it needs.');
    expect(inspectNode(p4, plan, 'wetland')).toBe('Well within limits.');
    expect(inspectThread(p4, plan, 't-river-mill')).toBe('At full stretch — the source has nothing left over.');
    expect(inspectThread(p4, plan, 't-river-wetland')).toBe('At full stretch — the source has nothing left over.');
    expect(inspectThread(p4, plan, 't-mill-village')).toBe("Running under capacity — the source can't fill it.");
  });

  it('L2 (intended): village and wetland both sit exactly on "just enough" — the boundary the level was tuned to', () => {
    const plan = p4At(2);
    expect(inspectNode(p4, plan, 'village')).toBe('Just enough to get by.');
    expect(inspectNode(p4, plan, 'wetland')).toBe('Just enough to get by.');
    expect(inspectThread(p4, plan, 't-river-mill')).toBe('At full stretch — the source has nothing left over.');
    expect(inspectThread(p4, plan, 't-river-wetland')).toBe("Running under capacity — the source can't fill it.");
    expect(inspectThread(p4, plan, 't-mill-village')).toBe("Running under capacity — the source can't fill it.");
  });

  it('L3: the village reads comfortable, the wetland now falls short — the trade-off is legible before Run', () => {
    const plan = p4At(3);
    expect(inspectNode(p4, plan, 'village')).toBe('Well within limits.');
    expect(inspectNode(p4, plan, 'wetland')).toBe('Falling short of what it needs.');
    expect(inspectThread(p4, plan, 't-river-mill')).toBe('At full stretch — the source has nothing left over.');
    expect(inspectThread(p4, plan, 't-river-wetland')).toBe("Running under capacity — the source can't fill it.");
    expect(inspectThread(p4, plan, 't-mill-village')).toBe('At full stretch — the source has nothing left over.');
  });

  it('the village and wetland readings are all three distinct across levels 1/2/3', () => {
    const villageReadings = [1, 2, 3].map((l) => inspectNode(p4, p4At(l as 1 | 2 | 3), 'village'));
    const wetlandReadings = [1, 2, 3].map((l) => inspectNode(p4, p4At(l as 1 | 2 | 3), 'wetland'));
    expect(new Set(villageReadings).size).toBe(3);
    expect(new Set(wetlandReadings).size).toBe(3);
  });

  it('the mill converter reads steady at L1/L2 and near capacity only at L3', () => {
    expect(inspectNode(p4, p4At(1), 'mill')).toBe('Running steadily.');
    expect(inspectNode(p4, p4At(2), 'mill')).toBe('Running steadily.');
    expect(inspectNode(p4, p4At(3), 'mill')).toBe('Near capacity.');
  });

  it('the river reads fully tapped at L1 and oversubscribed once strengthened', () => {
    expect(inspectNode(p4, p4At(1), 'river')).toBe('Fully tapped — every drop is already spoken for.');
    expect(inspectNode(p4, p4At(2), 'river')).toBe('Oversubscribed — asked for more than it makes.');
    expect(inspectNode(p4, p4At(3), 'river')).toBe('Oversubscribed — asked for more than it makes.');
  });
});

function allReadouts(puzzle: PuzzleDefinition, plan: Plan): string[] {
  const out: string[] = [];
  for (const n of puzzle.nodes) out.push(inspectNode(puzzle, plan, n.id));
  for (const t of plan.threads.filter((t) => t.active)) out.push(inspectThread(puzzle, plan, t.id));
  return out;
}

function expectSafe(puzzle: PuzzleDefinition, plan: Plan) {
  for (const text of allReadouts(puzzle, plan)) {
    expect(text.length).toBeGreaterThan(0);
    expect(/\d/.test(text)).toBe(false); // never a raw number
    for (const banned of BANNED_WORDS) {
      expect(text.toLowerCase()).not.toContain(banned.toLowerCase());
    }
  }
}

describe('inspect — safe and non-crashing on every puzzle it is enabled for', () => {
  it('P4: initial plan and all three strengthen levels', () => {
    for (const level of [1, 2, 3] as const) expectSafe(p4, p4At(level));
  });

  it('P5: initial (trap) plan and the intended reroute', () => {
    expectSafe(p5, initialPlan(p5));
    let plan = redirect(p5, initialPlan(p5), 't-s-bridge', 'ferry');
    plan = connect(p5, plan, 'ferry', 'market');
    expectSafe(p5, plan);
  });

  it('P6: initial plan and the intended verified-routes plan', () => {
    expectSafe(p6, initialPlan(p6));
    let plan = initialPlan(p6);
    plan = connect(p6, plan, 'notice', 'nara');
    plan = connect(p6, plan, 'nara', 'west');
    plan = connect(p6, plan, 'notice', 'tavi');
    plan = connect(p6, plan, 'tavi', 'east');
    plan = redirect(p6, plan, 't-lumo-east', 'nara');
    plan = redirect(p6, plan, 't-lumo-west', 'nara');
    expectSafe(p6, plan);
  });

  it('P7: initial plan and a shielded plan', () => {
    expectSafe(p7, initialPlan(p7));
    let plan = shield(p7, initialPlan(p7), 'mill');
    plan = shield(p7, plan, 'garden');
    expectSafe(p7, plan);
  });

  it('P8: initial (failing) plan and the ecology plan', () => {
    expectSafe(p8, initialPlan(p8));
    let plan = strengthen(p8, initialPlan(p8), 't-junction-mill', 2);
    plan = connect(p8, plan, 'junction', 'wetland');
    plan = connect(p8, plan, 'junction', 'channel');
    expectSafe(p8, plan);
  });
});

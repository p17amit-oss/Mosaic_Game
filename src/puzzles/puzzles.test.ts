// Headless proof of every puzzle's documented behavior (§1.2).
// Imports the pure engine directly — no DOM.

import { describe, expect, it } from 'vitest';
import { simulate } from '../engine/simulate';
import { classifyDelta } from '../engine/classify';
import {
  applyConnect,
  applyRedirect,
  applyShield,
  applyStrengthen,
  initialPlan,
} from '../engine/plan';
import { variantIndexForSeed } from '../engine/prng';
import type { Plan, PuzzleDefinition } from '../engine/types';
import { p1 } from './p1';
import { p2 } from './p2';
import { p3 } from './p3';
import { p4 } from './p4';
import { p5 } from './p5';
import { p6 } from './p6';
import { p7 } from './p7';
import { p8 } from './p8';

const SEED = 7;

function connect(puzzle: PuzzleDefinition, plan: Plan, s: string, d: string): Plan {
  const next = applyConnect(puzzle, plan, s, d);
  if (!next) throw new Error(`illegal connect ${s}→${d}`);
  return next;
}
function redirect(puzzle: PuzzleDefinition, plan: Plan, threadId: string, d: string): Plan {
  const next = applyRedirect(puzzle, plan, threadId, d);
  if (!next) throw new Error(`illegal redirect ${threadId}→${d}`);
  return next;
}
function strengthen(puzzle: PuzzleDefinition, plan: Plan, threadId: string, level: 1 | 2 | 3): Plan {
  const next = applyStrengthen(puzzle, plan, threadId, level);
  if (!next) throw new Error(`illegal strengthen ${threadId}→L${level}`);
  return next;
}
function shield(puzzle: PuzzleDefinition, plan: Plan, nodeId: string): Plan {
  const next = applyShield(puzzle, plan, nodeId, true);
  if (!next) throw new Error(`illegal shield ${nodeId}`);
  return next;
}

// ---------------------------------------------------------------------------

describe('P1 — The Empty Pool', () => {
  it('intended: one connect fills the pool by turn 3 and passes', () => {
    const plan = connect(p1, initialPlan(p1), 'spring', 'pool');
    const r = simulate(p1, plan, SEED);
    expect(r.success).toBe(true);
    expect(r.logs[2].nodes['pool'].stored).toBeGreaterThanOrEqual(8); // turn 3
    expect(r.logs[5].nodes['pool'].stored).toBeGreaterThanOrEqual(8);
  });

  it('doing nothing fails', () => {
    const r = simulate(p1, initialPlan(p1), SEED);
    expect(r.success).toBe(false);
    expect(r.headline).toBe('The pool is still waiting for water.');
  });
});

describe('P2 — The Flooded Garden', () => {
  it('intended: redirect the overflow thread to the wetland', () => {
    const plan = redirect(p2, initialPlan(p2), 't-pool-overflow', 'wetland');
    const r = simulate(p2, plan, SEED);
    expect(r.success).toBe(true);
    expect(r.logs[2].nodes['wetland'].stored).toBeGreaterThanOrEqual(6); // birds by turn 3
    expect(r.logs[5].nodes['garden'].health).toBe(5);
    expect(r.logs[5].nodes['pool'].stored).toBeGreaterThanOrEqual(6);
  });

  it('alt pass: redirect the overflow thread to the trench', () => {
    const plan = redirect(p2, initialPlan(p2), 't-pool-overflow', 'trench');
    expect(simulate(p2, plan, SEED).success).toBe(true);
  });

  it('failure (a): do nothing → the garden drowns', () => {
    const r = simulate(p2, initialPlan(p2), SEED);
    expect(r.success).toBe(false);
    expect(r.logs[5].nodes['garden'].health).toBe(0);
    expect(r.headline).toBe('The garden is drowning.');
  });

  it('failure (b): redirect the spring instead → the pool drains 10→4', () => {
    const plan = redirect(p2, initialPlan(p2), 't-spring-pool', 'wetland');
    const r = simulate(p2, plan, SEED);
    expect(r.success).toBe(false);
    expect(r.logs[5].nodes['garden'].health).toBe(5); // garden safe
    expect(r.logs[5].nodes['pool'].stored).toBe(4);
    expect(r.headline).toBe('The pool is draining.');
  });
});

describe('P3 — Two Gardens', () => {
  it('intended: connect junction→gardenB → equal 2/2 split, both pass', () => {
    const plan = connect(p3, initialPlan(p3), 'junction', 'gardenb');
    const r = simulate(p3, plan, SEED);
    expect(r.success).toBe(true);
    const t3 = r.logs[2];
    expect(t3.nodes['gardena'].intake).toBe(2);
    expect(t3.nodes['gardenb'].intake).toBe(2);
  });

  it('alt pass: connect spring→gardenB directly (proportional at the spring)', () => {
    const plan = connect(p3, initialPlan(p3), 'spring', 'gardenb');
    const r = simulate(p3, plan, SEED);
    expect(r.success).toBe(true);
    expect(r.logs[3].nodes['gardenb'].intake).toBe(2);
  });

  it('failure: leave B dry', () => {
    const r = simulate(p3, initialPlan(p3), SEED);
    expect(r.success).toBe(false);
    expect(r.headline).toBe('One garden thrived. One stayed dry.');
  });
});

describe('P4 — The Working Mill', () => {
  it('L1 (untouched): mill 3 / wetland 3 → village 3 < 4 → fail', () => {
    const r = simulate(p4, initialPlan(p4), SEED);
    expect(r.success).toBe(false);
    expect(r.headline).toBe('The village still needs more food.');
    const t3 = r.logs[2];
    expect(t3.threads['t-river-mill'].granted).toBe(3);
    expect(t3.threads['t-river-wetland'].granted).toBe(3);
    expect(t3.nodes['village'].intake).toBe(3);
    // optional wetland objective holds
    expect(r.objectiveResults.find((o) => o.objective.id === 'p4-wetland')!.met).toBe(true);
  });

  it('L2 (intended): mill 4 / wetland 2 → both objectives pass', () => {
    const plan = strengthen(p4, initialPlan(p4), 't-river-mill', 2);
    const r = simulate(p4, plan, SEED);
    expect(r.success).toBe(true);
    expect(r.headline).toBe('The system is stable.');
    const t3 = r.logs[2];
    expect(t3.threads['t-river-mill'].granted).toBe(4);
    expect(t3.threads['t-river-wetland'].granted).toBe(2);
    expect(t3.nodes['village'].intake).toBe(4);
    expect(r.objectiveResults.every((o) => o.met)).toBe(true);
  });

  it('L3: mill 5 / wetland 1 → mandatory passes, wetland fails to health 0', () => {
    const plan = strengthen(p4, initialPlan(p4), 't-river-mill', 3);
    const r = simulate(p4, plan, SEED);
    expect(r.success).toBe(true); // mandatory only
    const t3 = r.logs[2];
    expect(t3.threads['t-river-mill'].granted).toBe(5);
    expect(t3.threads['t-river-wetland'].granted).toBe(1);
    expect(r.logs[7].nodes['wetland'].health).toBe(0);
    expect(r.objectiveResults.find((o) => o.objective.id === 'p4-wetland')!.met).toBe(false);
    const lines = Object.fromEntries(r.descriptorLines.map((l) => [l.label, l.word]));
    expect(lines['Food production']).toBe('High');
    expect(lines['Wetland health']).toBe('Failing');
  });

  it('converter latency: input received on turn T feeds the village on turn T+1', () => {
    const plan = strengthen(p4, initialPlan(p4), 't-river-mill', 2);
    const r = simulate(p4, plan, SEED);
    expect(r.logs[0].nodes['village'].intake).toBe(0); // turn 1: mill has no output yet
    expect(r.logs[1].nodes['village'].intake).toBe(4); // turn 2: turn-1 input converted
  });
});

describe('P5 — The Blocked Road', () => {
  it('intended: reroute S via the ferry → bridge healthy, market ≥ 40', () => {
    let plan = redirect(p5, initialPlan(p5), 't-s-bridge', 'ferry');
    plan = connect(p5, plan, 'ferry', 'market');
    const r = simulate(p5, plan, SEED);
    expect(r.success).toBe(true);
    expect(r.logs[7].nodes['bridge'].health).toBe(5);
    const market = r.objectiveResults.find((o) => o.objective.id === 'p5-market')!;
    expect(market.perTarget['market']).toBe(42);
  });

  it('failure (a): untouched → bridge offline by turn 5, market starves', () => {
    const r = simulate(p5, initialPlan(p5), SEED);
    expect(r.success).toBe(false);
    expect(r.logs[4].nodes['bridge'].online).toBe(false); // end of turn 5
    expect(r.headline).toBe('The bridge closed under the crowd.');
    const market = r.objectiveResults.find((o) => o.objective.id === 'p5-market')!;
    expect(market.perTarget['market']).toBeLessThan(40);
  });

  it('failure (b): strengthen the bridge road to L3 without rerouting → still collapses', () => {
    const plan = strengthen(p5, initialPlan(p5), 't-bridge-market', 3);
    const r = simulate(p5, plan, SEED);
    expect(r.success).toBe(false);
    expect(r.logs[7].nodes['bridge'].health).toBe(0);
    // brute force moved people faster for a while…
    expect(r.logs[1].threads['t-bridge-market'].granted).toBe(6);
    // …but delivered less overall than the reroute
    const market = r.objectiveResults.find((o) => o.objective.id === 'p5-market')!;
    expect(market.perTarget['market']).toBeLessThan(40);
  });
});

describe('P6 — The Rumour', () => {
  function intendedPlan(): Plan {
    let plan = initialPlan(p6);
    plan = connect(p6, plan, 'notice', 'nara');
    plan = connect(p6, plan, 'nara', 'west');
    plan = connect(p6, plan, 'notice', 'tavi');
    plan = connect(p6, plan, 'tavi', 'east');
    plan = redirect(p6, plan, 't-lumo-east', 'nara');
    plan = redirect(p6, plan, 't-lumo-west', 'nara');
    return plan;
  }

  it('intended: verified routes win — both settlements believe the facts', () => {
    const r = simulate(p6, intendedPlan(), SEED);
    expect(r.success).toBe(true);
    const last = r.logs[5];
    expect(last.nodes['east'].belief).toBe('fact');
    expect(last.nodes['west'].belief).toBe('fact');
  });

  it('rumour packets visibly die at the verifier and never reach a settlement', () => {
    const r = simulate(p6, intendedPlan(), SEED);
    const absorbed = r.logs.flatMap((l) => l.packetEvents).filter((e) => e.kind === 'absorb');
    expect(absorbed.length).toBeGreaterThan(0);
    expect(absorbed.every((e) => e.nodeId === 'nara' && e.resource === 'rumour')).toBe(true);
    const beliefs = r.logs.flatMap((l) => l.packetEvents).filter((e) => e.kind === 'believe');
    expect(beliefs.every((e) => e.resource === 'fact')).toBe(true);
  });

  it('timing race: facts connected but Lumo untouched → the rumour lands first (turn 3 vs 4)', () => {
    let plan = initialPlan(p6);
    plan = connect(p6, plan, 'notice', 'nara');
    plan = connect(p6, plan, 'nara', 'west');
    plan = connect(p6, plan, 'notice', 'tavi');
    plan = connect(p6, plan, 'tavi', 'east');
    const r = simulate(p6, plan, SEED);
    expect(r.success).toBe(false);
    expect(r.headline).toBe('The rumour arrived first.');
    expect(r.logs[2].nodes['east'].belief).toBe('rumour'); // rumour lands turn 3
    expect(r.logs[2].nodes['west'].belief).toBe('rumour');
    // facts do arrive on turn 4 — one turn too late
    const factArrivals = r.logs[3].packetEvents.filter(
      (e) => e.kind === 'arrive' && e.resource === 'fact' && (e.nodeId === 'east' || e.nodeId === 'west'),
    );
    expect(factArrivals.length).toBeGreaterThan(0);
  });

  it('redirecting only one Lumo thread still loses the other settlement', () => {
    let plan = initialPlan(p6);
    plan = connect(p6, plan, 'notice', 'nara');
    plan = connect(p6, plan, 'nara', 'west');
    plan = connect(p6, plan, 'notice', 'tavi');
    plan = connect(p6, plan, 'tavi', 'east');
    plan = redirect(p6, plan, 't-lumo-east', 'nara');
    const r = simulate(p6, plan, SEED);
    expect(r.success).toBe(false);
    expect(r.logs[5].nodes['east'].belief).toBe('fact');
    expect(r.logs[5].nodes['west'].belief).toBe('rumour');
  });
});

describe('P7 — The Sudden Storm', () => {
  // Fixed seeds proven to select each variant.
  const seedA = (() => {
    for (let s = 1; s < 1000; s++) if (variantIndexForSeed(s, 2) === 0) return s;
    throw new Error('no seed for variant A');
  })();
  const seedB = (() => {
    for (let s = 1; s < 1000; s++) if (variantIndexForSeed(s, 2) === 1) return s;
    throw new Error('no seed for variant B');
  })();

  function planWith(...ids: string[]): Plan {
    let plan = initialPlan(p7);
    for (const id of ids) plan = shield(p7, plan, id);
    return plan;
  }

  it('mill + garden shielded passes BOTH storm variants', () => {
    for (const seed of [seedA, seedB]) {
      const r = simulate(p7, planWith('mill', 'garden'), seed);
      expect(r.success).toBe(true);
    }
  });

  it('mill + settlement shielded passes BOTH storm variants', () => {
    for (const seed of [seedA, seedB]) {
      const r = simulate(p7, planWith('mill', 'settlement'), seed);
      expect(r.success).toBe(true);
    }
  });

  it('garden + settlement (no mill) fails BOTH variants: the cascade starves the settlement', () => {
    for (const seed of [seedA, seedB]) {
      const r = simulate(p7, planWith('garden', 'settlement'), seed);
      expect(r.success).toBe(false);
      expect(r.headline).toBe('The storm found the unguarded mill.');
      expect(r.logs[7].nodes['mill'].online).toBe(false);
      expect(r.logs[7].nodes['settlement'].health).toBe(0); // starved from turn 4
    }
  });

  it('a shielded hit costs 1 health and stays online; an unshielded hit goes offline', () => {
    const r = simulate(p7, planWith('mill', 'settlement'), seedA); // variant A hits garden+mill
    const t4 = r.logs[3];
    expect(t4.nodes['mill'].health).toBe(4);
    expect(t4.nodes['mill'].online).toBe(true);
    expect(t4.nodes['garden'].online).toBe(false);
    expect(t4.nodes['garden'].health).toBe(0);
  });
});

describe('P8 — The Living Delta', () => {
  const ecologyPlan = (): Plan => {
    let plan = initialPlan(p8);
    plan = strengthen(p8, plan, 't-junction-mill', 2);
    plan = connect(p8, plan, 'junction', 'wetland');
    plan = connect(p8, plan, 'junction', 'channel');
    return plan;
  };
  const outputPlan = (): Plan => {
    let plan = initialPlan(p8);
    plan = strengthen(p8, plan, 't-junction-mill', 3);
    plan = connect(p8, plan, 'junction', 'channel');
    return plan;
  };
  const shieldPlan = (): Plan => {
    let plan = initialPlan(p8);
    plan = connect(p8, plan, 'junction', 'channel');
    plan = shield(p8, plan, 'setta');
    return plan;
  };

  it('untouched plan FAILS: dry channel, surge overflow onto Settlement A', () => {
    const r = simulate(p8, initialPlan(p8), SEED);
    expect(r.success).toBe(false);
    const channel = r.objectiveResults.find((o) => o.objective.id === 'p8-channel')!;
    expect(channel.met).toBe(false);
    expect(channel.perTarget['channel']).toBe(0);
    const health = r.objectiveResults.find((o) => o.objective.id === 'p8-setta-health')!;
    expect(health.met).toBe(false);
    // no overflow before the surge; overflow during turns 5–6
    for (const t of [0, 1, 2, 3]) expect(r.logs[t].overflowEvents).toHaveLength(0);
    expect(r.logs[4].overflowEvents.some((e) => e.toId === 'setta')).toBe(true);
    expect(r.logs[5].overflowEvents.some((e) => e.toId === 'setta')).toBe(true);
  });

  it('ecology plan passes with no overflow at all — ecology doubles as flood control', () => {
    const r = simulate(p8, ecologyPlan(), SEED);
    expect(r.success).toBe(true);
    expect(r.logs.every((l) => l.overflowEvents.length === 0)).toBe(true);
    expect(r.objectiveResults.find((o) => o.objective.id === 'p8-wetland')!.met).toBe(true);
    expect(r.objectiveResults.find((o) => o.objective.id === 'p8-garden')!.met).toBe(true);
    expect(r.objectiveResults.find((o) => o.objective.id === 'p8-settb')!.met).toBe(false); // the trade-off
    expect(classifyDelta(ecologyPlan(), r)).toBe('ecology');
  });

  it('output plan passes: mill at L3, Settlement A prosperous, wetland left dry', () => {
    const r = simulate(p8, outputPlan(), SEED);
    expect(r.success).toBe(true);
    expect(r.objectiveResults.find((o) => o.objective.id === 'p8-wetland')!.met).toBe(false);
    expect(classifyDelta(outputPlan(), r)).toBe('output');
  });

  it('shield plan passes: the shield sheds the surge overflow', () => {
    const r = simulate(p8, shieldPlan(), SEED);
    expect(r.success).toBe(true);
    // overflow happens but Settlement A is protected
    expect(r.logs.some((l) => l.overflowEvents.some((e) => e.toId === 'setta'))).toBe(true);
    expect(r.logs[7].nodes['setta'].health).toBeGreaterThanOrEqual(2);
    expect(classifyDelta(shieldPlan(), r)).toBe('resilience');
  });

  it('two structurally different passing plans classify into different philosophies', () => {
    const eco = simulate(p8, ecologyPlan(), SEED);
    const out = simulate(p8, outputPlan(), SEED);
    expect(eco.success && out.success).toBe(true);
    const ecoIds = new Set(ecologyPlan().threads.map((t) => `${t.sourceId}->${t.destinationId}@${t.level}`));
    const outIds = new Set(outputPlan().threads.map((t) => `${t.sourceId}->${t.destinationId}@${t.level}`));
    expect(ecoIds).not.toEqual(outIds);
    expect(classifyDelta(ecologyPlan(), eco)).not.toBe(classifyDelta(outputPlan(), out));
  });

  it('channel alone is not enough: the buffer still overflows onto Settlement A', () => {
    let plan = initialPlan(p8);
    plan = connect(p8, plan, 'junction', 'channel');
    const r = simulate(p8, plan, SEED);
    expect(r.success).toBe(false);
    const health = r.objectiveResults.find((o) => o.objective.id === 'p8-setta-health')!;
    expect(health.met).toBe(false);
  });
});

describe('cross-puzzle guarantees', () => {
  it('same seed, same plan → identical result (determinism)', () => {
    const plan = connect(p3, initialPlan(p3), 'junction', 'gardenb');
    const a = simulate(p3, plan, 123);
    const b = simulate(p3, plan, 123);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('every puzzle lists mandatory objectives before optional ones', () => {
    for (const p of [p1, p2, p3, p4, p5, p6, p7, p8]) {
      const firstOptional = p.objectives.findIndex((o) => !o.mandatory);
      if (firstOptional === -1) continue;
      expect(p.objectives.slice(firstOptional).every((o) => !o.mandatory)).toBe(true);
    }
  });

  it('locked threads refuse redirects', () => {
    expect(applyRedirect(p3, initialPlan(p3), 't-spring-junction', 'gardenb')).toBeNull();
  });

  it('shields are limited to shieldsAvailable', () => {
    let plan = initialPlan(p7);
    plan = shield(p7, plan, 'mill');
    plan = shield(p7, plan, 'garden');
    expect(applyShield(p7, plan, 'settlement', true)).toBeNull();
  });
});

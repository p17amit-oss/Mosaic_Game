// Copy rules (§10): banned strings must appear nowhere in player-facing copy.
// Sweeps the shared UI strings plus every text field of every puzzle, plus the
// philosophy card copy.

import { describe, expect, it } from 'vitest';
import { allUiStrings } from './strings';
import { PUZZLES } from '../puzzles';
import { PHILOSOPHY_COPY } from '../engine/classify';

const BANNED = [
  'Perfect',
  'Genius',
  'Brilliant',
  'Best solution',
  'IQ',
  'intelligence',
  'score',
  'test',
  'personality',
  'assessment',
  'cognitive',
  'profile',
  'grade',
];

function puzzleStrings(): string[] {
  const out: string[] = [];
  for (const p of PUZZLES) {
    out.push(p.title, p.objectiveLine, p.successHeadline);
    for (const n of p.nodes) out.push(n.label);
    for (const o of p.objectives) out.push(o.description, o.failureHeadline);
    for (const d of p.resultDescriptors) {
      out.push(d.label);
      for (const r of d.ranges ?? []) out.push(r.word);
      if (d.beliefWords) out.push(d.beliefWords.fact, d.beliefWords.rumour, d.beliefWords.none);
    }
    for (const h of p.hints) out.push(h.text);
  }
  for (const c of Object.values(PHILOSOPHY_COPY)) out.push(c.name, c.line);
  return out;
}

describe('copy rules', () => {
  const all = [...allUiStrings(), ...puzzleStrings()];

  it('has copy to check', () => {
    expect(all.length).toBeGreaterThan(80);
  });

  it.each(BANNED)('never contains "%s" in any casing', (banned) => {
    const needle = banned.toLowerCase();
    const offenders = all.filter((s) => s.toLowerCase().includes(needle));
    expect(offenders).toEqual([]);
  });
});

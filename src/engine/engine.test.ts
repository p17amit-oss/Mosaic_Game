import { describe, expect, it } from 'vitest';
import { allocate } from './simulate';
import { variantIndexForSeed } from './prng';

describe('weighted allocation (§4.3)', () => {
  it('grants every request when supply covers demand', () => {
    const g = allocate(10, [
      { id: 'a', level: 1, request: 3 },
      { id: 'b', level: 1, request: 4 },
    ]);
    expect(g.get('a')).toBe(3);
    expect(g.get('b')).toBe(4);
  });

  it('splits equally between equal-level threads (P3, P4-L1)', () => {
    const g = allocate(6, [
      { id: 'mill', level: 1, request: 3 },
      { id: 'wetland', level: 1, request: 3 },
    ]);
    expect(g.get('mill')).toBe(3);
    expect(g.get('wetland')).toBe(3);
  });

  it('weights level 2 vs 1 as 4/2 on supply 6 (P4-L2)', () => {
    const g = allocate(6, [
      { id: 'mill', level: 2, request: 4 },
      { id: 'wetland', level: 1, request: 3 },
    ]);
    expect(g.get('mill')).toBe(4);
    expect(g.get('wetland')).toBe(2);
  });

  it('sends the fractional-tie remainder to the higher level (P4-L3: 5/1)', () => {
    const g = allocate(6, [
      { id: 'mill', level: 3, request: 5 },
      { id: 'wetland', level: 1, request: 3 },
    ]);
    expect(g.get('mill')).toBe(5);
    expect(g.get('wetland')).toBe(1);
  });

  it('breaks equal-level ties by thread id order', () => {
    const g = allocate(7, [
      { id: 'b-thread', level: 1, request: 2 },
      { id: 'a-thread', level: 1, request: 2 },
      { id: 'c-thread', level: 1, request: 2 },
      { id: 'd-thread', level: 1, request: 2 },
    ]);
    // floor(7/4)=1 each, remainder 3 → a, b, c get the extra unit
    expect(g.get('a-thread')).toBe(2);
    expect(g.get('b-thread')).toBe(2);
    expect(g.get('c-thread')).toBe(2);
    expect(g.get('d-thread')).toBe(1);
  });

  it('never grants beyond a request; surplus stays with the source', () => {
    const g = allocate(100, [{ id: 'a', level: 3, request: 5 }]);
    expect(g.get('a')).toBe(5);
  });
});

describe('storm variant selection', () => {
  it('is deterministic per seed and covers both variants across seeds', () => {
    const found = new Set<number>();
    for (let seed = 1; seed <= 50; seed++) {
      const v = variantIndexForSeed(seed, 2);
      expect(variantIndexForSeed(seed, 2)).toBe(v);
      found.add(v);
    }
    expect(found).toEqual(new Set([0, 1]));
  });
});

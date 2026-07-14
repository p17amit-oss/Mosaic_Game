import type { PuzzleDefinition } from '../engine/types';

// P1 — The Empty Pool (teaches: Connect)
// Intended: one Connect, Spring→Pool. The pool reaches 8 by turn 3 and the
// Glowfin arrives. Expected completion 15–30 s.
export const p1: PuzzleDefinition = {
  id: 'p1',
  title: 'The Empty Pool',
  objectiveLine: 'The pool has gone dry. Bring the water back.',
  teaches: 'connect',
  turns: 6,
  tools: ['connect'],
  shieldsAvailable: 0,
  disturbances: [],
  nodes: [
    {
      id: 'spring',
      label: 'Spring',
      kind: 'source',
      position: { x: 82, y: 108 },
      resource: 'water',
      productionPerTurn: 3,
      storageCapacity: 6,
      visualShape: 'circle',
    },
    {
      id: 'channelruin',
      label: 'Broken channel',
      kind: 'relay',
      position: { x: 196, y: 268 },
      decorative: true,
      visualShape: 'rect',
    },
    {
      id: 'pool',
      label: 'Pool',
      kind: 'store',
      position: { x: 300, y: 430 },
      storageCapacity: 10,
      initialStored: 0,
      visualShape: 'circle',
    },
  ],
  threads: [],
  allowedConnections: [
    { sourceId: 'spring', destinationId: 'pool', resource: 'water', capacityPerLevel: [3] },
  ],
  objectives: [
    {
      id: 'p1-pool',
      mandatory: true,
      description: 'Fill the pool',
      metric: 'storedAtEnd',
      targetIds: ['pool'],
      comparator: '>=',
      value: 8,
      failureHeadline: 'The pool is still waiting for water.',
    },
  ],
  successHeadline: 'The pool is full. Something small is happy about it.',
  resultDescriptors: [
    {
      id: 'p1-d-pool',
      label: 'Pool',
      kind: 'range',
      metric: 'storedAtEnd',
      targetId: 'pool',
      ranges: [
        { min: 0, max: 3, word: 'Dry' },
        { min: 4, max: 7, word: 'Filling' },
        { min: 8, max: 99, word: 'Full' },
      ],
    },
    {
      id: 'p1-d-spring',
      label: 'Spring',
      kind: 'range',
      metric: 'avgIntake',
      targetId: 'spring',
      ranges: [{ min: 0, max: 999, word: 'Steady' }],
    },
  ],
  hints: [
    { text: 'The pool sits empty, far from the spring.', targetIds: ['pool'] },
    { text: 'Nothing carries the spring water anywhere.', targetIds: ['spring'] },
    {
      text: 'Try drawing a thread from the spring.',
      targetIds: ['spring', 'pool'],
      ghost: { sourceId: 'spring', destinationId: 'pool' },
    },
    {
      text: 'Drag from the spring to the pool.',
      targetIds: ['spring', 'pool'],
      ghost: { sourceId: 'spring', destinationId: 'pool' },
    },
  ],
  intendedSolutionNote:
    'Connect spring→pool. Pool gains 3/turn from turn 1 (same-turn delivery), reaches 9 ≥ 8 at turn 3, caps at 10. storedAtEnd 10 ≥ 8 passes.',
};

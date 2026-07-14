import type { PuzzleDefinition } from '../engine/types';

// P2 — The Flooded Garden (teaches: Redirect, side effects, locked vs live threads)
// The pool stays full (+3 in, −1 evaporation) and sheds 2/turn of overflow down
// the overflow thread. Intended: redirect the OVERFLOW thread away from the
// garden (wetland or trench). Redirecting the spring instead drains the pool.
export const p2: PuzzleDefinition = {
  id: 'p2',
  title: 'The Flooded Garden',
  objectiveLine: 'The pool overflows into the garden. Give the water somewhere else to go.',
  teaches: 'redirect',
  turns: 6,
  tools: ['redirect'],
  shieldsAvailable: 0,
  disturbances: [],
  nodes: [
    {
      id: 'spring',
      label: 'Spring',
      kind: 'source',
      position: { x: 70, y: 96 },
      resource: 'water',
      productionPerTurn: 3,
      storageCapacity: 6,
      visualShape: 'circle',
    },
    {
      id: 'pool',
      label: 'Pool',
      kind: 'store',
      position: { x: 206, y: 216 },
      storageCapacity: 10,
      initialStored: 10,
      consumptionPerTurn: 1, // evaporation
      visualShape: 'circle',
    },
    {
      id: 'garden',
      label: 'Garden',
      kind: 'consumer',
      position: { x: 322, y: 330 },
      health: 5,
      visualShape: 'organic',
    },
    {
      id: 'wetland',
      label: 'Wetland',
      kind: 'store',
      position: { x: 84, y: 414 },
      storageCapacity: 14,
      initialStored: 0,
      visualShape: 'organic',
    },
    {
      id: 'trench',
      label: 'Storage trench',
      kind: 'store',
      position: { x: 292, y: 482 },
      storageCapacity: 12,
      initialStored: 0,
      visualShape: 'rect',
    },
  ],
  threads: [
    {
      id: 't-spring-pool',
      sourceId: 'spring',
      destinationId: 'pool',
      resource: 'water',
      capacityPerLevel: [3],
      level: 1,
      delayTurns: 0,
      lossPerTurn: 0,
      editable: true,
      strengthenable: false,
      active: true,
    },
    {
      id: 't-pool-overflow',
      sourceId: 'pool',
      destinationId: 'garden',
      resource: 'water',
      capacityPerLevel: [2],
      level: 1,
      delayTurns: 0,
      lossPerTurn: 0,
      editable: true,
      strengthenable: false,
      overflow: true, // carries structural overflow only
      active: true,
    },
  ],
  allowedConnections: [
    { sourceId: 'pool', destinationId: 'wetland', resource: 'water', capacityPerLevel: [2] },
    { sourceId: 'pool', destinationId: 'trench', resource: 'water', capacityPerLevel: [2] },
    { sourceId: 'spring', destinationId: 'wetland', resource: 'water', capacityPerLevel: [3] },
  ],
  objectives: [
    {
      id: 'p2-garden',
      mandatory: true,
      description: 'Keep the garden healthy',
      metric: 'healthAtEnd',
      targetIds: ['garden'],
      comparator: '>=',
      value: 4,
      failureHeadline: 'The garden is drowning.',
    },
    {
      id: 'p2-pool',
      mandatory: true,
      description: 'Keep the pool full',
      metric: 'storedAtEnd',
      targetIds: ['pool'],
      comparator: '>=',
      value: 6,
      failureHeadline: 'The pool is draining.',
    },
  ],
  successHeadline: 'The garden recovered. The water found a better home.',
  resultDescriptors: [
    {
      id: 'p2-d-garden',
      label: 'Garden',
      kind: 'range',
      metric: 'healthAtEnd',
      targetId: 'garden',
      ranges: [
        { min: 0, max: 1, word: 'Drowning' },
        { min: 2, max: 3, word: 'Waterlogged' },
        { min: 4, max: 5, word: 'Healthy' },
      ],
    },
    {
      id: 'p2-d-pool',
      label: 'Pool',
      kind: 'range',
      metric: 'storedAtEnd',
      targetId: 'pool',
      ranges: [
        { min: 0, max: 5, word: 'Draining' },
        { min: 6, max: 99, word: 'Steady' },
      ],
    },
    {
      id: 'p2-d-wetland',
      label: 'Wetland',
      kind: 'range',
      metric: 'storedAtEnd',
      targetId: 'wetland',
      ranges: [
        { min: 0, max: 5, word: 'Quiet' },
        { min: 6, max: 99, word: 'Alive with birds' },
      ],
    },
  ],
  hints: [
    { text: 'The garden is taking on water it never asked for.', targetIds: ['garden'] },
    { text: 'The overflow thread carries the spill straight into the garden.', targetIds: ['t-pool-overflow'] },
    {
      text: 'Try moving where the overflow goes — not where the spring goes.',
      targetIds: ['t-pool-overflow', 'wetland', 'trench'],
    },
    {
      text: 'Hold the overflow thread and drag its end to the wetland.',
      targetIds: ['t-pool-overflow', 'wetland'],
      ghost: { sourceId: 'pool', destinationId: 'wetland' },
    },
  ],
  intendedSolutionNote:
    'Redirect t-pool-overflow garden→wetland (alt: →trench). Pool stays 10 (+3 −1 −2 overflow), wetland hits 6 at turn 3 (birds). Fail (a): untouched → garden −1/turn → 0 at end < 4. Fail (b): redirect t-spring-pool →wetland → pool 10→4 < 6 (garden safe).',
};

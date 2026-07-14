import type { PuzzleDefinition } from '../engine/types';

// P6 — The Rumour (domain transfer: information — the strategic gate puzzle)
// Packets: every info thread takes 1 turn to traverse; a relay with
// relayDelay 0 (Lumo) forwards the same turn it receives, a relay with
// relayDelay 1 (Nara, Tavi) holds for one turn. So:
//   rumour: emit T1 → Lumo T2 → settlements T3
//   fact:   emit T1 → Nara/Tavi T2 → forwarded T3 → settlements T4
// Any un-redirected Lumo link therefore loses the race for that settlement.
// Nara verifies: rumour packets die there, visibly.
export const p6: PuzzleDefinition = {
  id: 'p6',
  title: 'The Rumour',
  objectiveLine: 'A rumour is spreading faster than the truth. Make sure both settlements hear the facts.',
  teaches: 'information',
  turns: 6,
  tools: ['connect', 'redirect'],
  shieldsAvailable: 0,
  disturbances: [],
  nodes: [
    {
      id: 'rumour',
      label: 'Rumour',
      kind: 'source',
      position: { x: 62, y: 92 },
      resource: 'rumour',
      productionPerTurn: 1,
      visualShape: 'organic',
    },
    {
      id: 'notice',
      label: 'Notice board',
      kind: 'source',
      position: { x: 322, y: 78 },
      resource: 'fact',
      productionPerTurn: 1,
      visualShape: 'rect',
    },
    {
      id: 'lumo',
      label: 'Lumo',
      kind: 'relay',
      position: { x: 168, y: 156 },
      relayDelay: 0, // fast and wide
      visualShape: 'figure',
    },
    {
      id: 'nara',
      label: 'Nara',
      kind: 'relay',
      position: { x: 252, y: 262 },
      relayDelay: 1,
      verifier: true, // absorbs rumours
      visualShape: 'figure',
    },
    {
      id: 'tavi',
      label: 'Tavi',
      kind: 'relay',
      position: { x: 116, y: 314 },
      relayDelay: 1,
      visualShape: 'figure',
    },
    {
      id: 'east',
      label: 'East settlement',
      kind: 'sink',
      position: { x: 314, y: 434 },
      visualShape: 'circle',
    },
    {
      id: 'west',
      label: 'West settlement',
      kind: 'sink',
      position: { x: 96, y: 470 },
      visualShape: 'circle',
    },
  ],
  threads: [
    {
      id: 't-rumour-lumo',
      sourceId: 'rumour',
      destinationId: 'lumo',
      resource: 'rumour',
      capacityPerLevel: [1],
      level: 1,
      delayTurns: 1,
      lossPerTurn: 0,
      editable: false,
      strengthenable: false,
      locked: true,
      active: true,
    },
    {
      id: 't-lumo-east',
      sourceId: 'lumo',
      destinationId: 'east',
      resource: 'rumour',
      capacityPerLevel: [1],
      level: 1,
      delayTurns: 1,
      lossPerTurn: 0,
      editable: true,
      strengthenable: false,
      active: true,
    },
    {
      id: 't-lumo-west',
      sourceId: 'lumo',
      destinationId: 'west',
      resource: 'rumour',
      capacityPerLevel: [1],
      level: 1,
      delayTurns: 1,
      lossPerTurn: 0,
      editable: true,
      strengthenable: false,
      active: true,
    },
  ],
  allowedConnections: [
    { sourceId: 'notice', destinationId: 'nara', resource: 'fact', capacityPerLevel: [1], delayTurns: 1 },
    { sourceId: 'notice', destinationId: 'tavi', resource: 'fact', capacityPerLevel: [1], delayTurns: 1 },
    { sourceId: 'nara', destinationId: 'east', resource: 'fact', capacityPerLevel: [1], delayTurns: 1 },
    { sourceId: 'nara', destinationId: 'west', resource: 'fact', capacityPerLevel: [1], delayTurns: 1 },
    { sourceId: 'tavi', destinationId: 'east', resource: 'fact', capacityPerLevel: [1], delayTurns: 1 },
    { sourceId: 'tavi', destinationId: 'west', resource: 'fact', capacityPerLevel: [1], delayTurns: 1 },
    { sourceId: 'lumo', destinationId: 'nara', resource: 'rumour', capacityPerLevel: [1], delayTurns: 1 },
  ],
  objectives: [
    {
      id: 'p6-belief',
      mandatory: true,
      description: 'Both settlements believe the facts',
      metric: 'beliefIs',
      targetIds: ['east', 'west'],
      comparator: '==',
      value: 'fact',
      failureHeadline: 'The rumour arrived first.',
    },
  ],
  successHeadline: 'Both settlements heard the facts first.',
  resultDescriptors: [
    {
      id: 'p6-d-east',
      label: 'East believes',
      kind: 'belief',
      targetId: 'east',
      beliefWords: { fact: 'The facts', rumour: 'The rumour', none: 'Nothing yet' },
    },
    {
      id: 'p6-d-west',
      label: 'West believes',
      kind: 'belief',
      targetId: 'west',
      beliefWords: { fact: 'The facts', rumour: 'The rumour', none: 'Nothing yet' },
    },
  ],
  hints: [
    { text: 'The settlements only believe whichever word reaches them first.', targetIds: ['east', 'west'] },
    { text: 'Lumo passes everything along the moment it arrives — including the rumour.', targetIds: ['lumo', 't-lumo-east', 't-lumo-west'] },
    {
      text: 'Nara checks what she hears. Rumours end with her. The notice board is still unread.',
      targetIds: ['nara', 'notice'],
    },
    {
      text: 'Connect the notice board through Nara and Tavi, and hold each of Lumo’s threads to send them into Nara.',
      targetIds: ['t-lumo-east', 't-lumo-west', 'nara'],
      ghost: { sourceId: 'notice', destinationId: 'nara' },
    },
  ],
  intendedSolutionNote:
    'Connect notice→nara, nara→west, notice→tavi, tavi→east; redirect t-lumo-east and t-lumo-west into Nara, where rumours are absorbed. Facts reach both settlements on turn 4. Fail: fact routes connected but Lumo untouched → rumours land turn 3, beliefs = rumour.',
};

// Flow Lab domain model. Pure data — no DOM, no framework imports.

export type Resource = 'water' | 'food' | 'traveller' | 'fact' | 'rumour';

export const PACKET_RESOURCES: readonly Resource[] = ['fact', 'rumour'];

export function isPacketResource(r: Resource): boolean {
  return r === 'fact' || r === 'rumour';
}

export type NodeKind =
  | 'source'
  | 'store'
  | 'consumer'
  | 'converter'
  | 'relay'
  | 'junction'
  | 'sink';

export type VisualShape = 'circle' | 'rect' | 'organic' | 'figure';

export interface NodeDef {
  id: string;
  label: string;
  kind: NodeKind;
  position: { x: number; y: number };
  resource?: Resource; // what it produces or consumes
  storageCapacity?: number;
  initialStored?: number; // for converters this seeds the OUTPUT store
  productionPerTurn?: number;
  consumptionPerTurn?: number;
  minIntakePerTurn?: number; // below this on a turn = deficit → health −1
  maxTolerancePerTurn?: number; // above this on a turn = stress → health −1
  health?: number; // 0–5, default 5; 0 = permanently offline
  overflowTargetId?: string; // where structural overflow is routed (§4.5)
  convert?: { to: Resource; ratio: number }; // converters (Mill): input→output
  verifier?: boolean; // absorbs rumour packets (info puzzles)
  relayDelay?: number; // info relays: turns to forward a packet (0 = same turn)
  shieldable?: boolean;
  decorative?: boolean; // rendered but outside the simulation (P1 broken channel)
  visualShape: VisualShape;
}

export interface ThreadDef {
  id: string;
  sourceId: string;
  destinationId: string;
  resource: Resource;
  capacityPerLevel: number[]; // [L1] or [L1,L2,L3]
  level: 1 | 2 | 3;
  delayTurns: number;
  lossPerTurn: number;
  editable: boolean; // can be Redirected
  strengthenable: boolean;
  locked?: boolean; // shows lock glyph on long-press, refuses edits
  overflow?: boolean; // carries structural overflow only, never regular allocation (P2)
  active: boolean;
}

export interface AllowedConnection {
  sourceId: string;
  destinationId: string;
  resource: Resource;
  capacityPerLevel: number[];
  delayTurns?: number; // default 0 (quantities); info threads use 1
}

export interface Disturbance {
  id: string;
  kind: 'storm' | 'flood-surge';
  triggerTurn: number;
  durationTurns: number;
  variants: { affectedNodeIds: string[] }[]; // storm picks one variant via seed
  // storm: unshielded hit → health 0 (permanently offline); shielded hit → health −1, stays online
  // flood-surge: multiplies named sources' production by surgeFactor during the window
  surgeFactor?: number;
  surgeSourceIds?: string[];
}

export type ObjectiveMetric =
  | 'storedAtEnd'
  | 'healthAtEnd'
  | 'intakeTurns'
  | 'totalDelivered'
  | 'beliefIs'
  | 'openTurnsInWindow'
  | 'operationalCount';

export interface Objective {
  id: string;
  mandatory: boolean;
  description: string; // player-facing, world-voiced
  metric: ObjectiveMetric;
  targetIds: string[];
  comparator: '>=' | '<=' | '==';
  value: number | 'fact';
  threshold?: number; // per-turn intake threshold for intakeTurns / openTurnsInWindow
  window?: [number, number]; // inclusive turn range for windowed metrics
  failureHeadline: string; // shown when this is the first unmet mandatory objective
}

export type ToolId = 'connect' | 'redirect' | 'strengthen' | 'protect';

export interface DescriptorRange {
  min: number;
  max: number; // inclusive
  word: string;
}

export interface ResultDescriptor {
  id: string;
  label: string; // e.g. "Food production"
  kind: 'range' | 'belief';
  metric?: 'storedAtEnd' | 'healthAtEnd' | 'avgIntake' | 'totalDelivered' | 'openTurns' | 'intakeTurns';
  targetId: string;
  threshold?: number;
  window?: [number, number];
  ranges?: DescriptorRange[];
  beliefWords?: { fact: string; rumour: string; none: string };
}

export interface HintLevel {
  text: string;
  targetIds: string[]; // elements to highlight (node or thread ids)
  ghost?: { sourceId: string; destinationId: string }; // L3/L4 preview or demo action
}

export interface PuzzleDefinition {
  id: string;
  title: string;
  objectiveLine: string; // one sentence, top of screen
  nodes: NodeDef[];
  threads: ThreadDef[];
  allowedConnections: AllowedConnection[];
  tools: ToolId[];
  shieldsAvailable: number;
  turns: number; // default 8
  disturbances: Disturbance[];
  objectives: Objective[]; // mandatory first, then optional
  resultDescriptors: ResultDescriptor[];
  hints: [HintLevel, HintLevel, HintLevel, HintLevel]; // 4 escalating levels (§9)
  successHeadline: string;
  intendedSolutionNote: string; // for tests + report, never shown to player
  teaches: string;
}

// ---------------------------------------------------------------------------
// Player plan: what the tools edit. Threads carry full state so a plan is
// self-contained and snapshot-able for Undo.
// ---------------------------------------------------------------------------

export interface PlanThread {
  id: string;
  sourceId: string;
  destinationId: string;
  resource: Resource;
  capacityPerLevel: number[];
  level: 1 | 2 | 3;
  delayTurns: number;
  lossPerTurn: number;
  editable: boolean;
  strengthenable: boolean;
  locked: boolean;
  overflow: boolean;
  active: boolean;
  created: boolean; // player-created via Connect (vs pre-existing)
}

export interface Plan {
  threads: PlanThread[];
  shields: string[]; // node ids currently protected
}

// ---------------------------------------------------------------------------
// Simulation output
// ---------------------------------------------------------------------------

export type NodeVisualState = 'thriving' | 'stable' | 'stressed' | 'failing' | 'offline';

export interface NodeTurnLog {
  stored: number;
  outStored?: number; // converters: output store
  intake: number;
  overflowIn: number;
  outflow: number;
  health: number;
  online: boolean;
  deficit: boolean;
  stressed: boolean; // over-tolerance or flooded this turn
  flooded: boolean; // took overflow damage this turn
  stormHit: boolean;
  belief: 'fact' | 'rumour' | null;
  supplied: boolean;
  state: NodeVisualState;
}

export interface PacketEvent {
  kind: 'emit' | 'arrive' | 'absorb' | 'forward' | 'believe' | 'lost';
  nodeId: string;
  resource: 'fact' | 'rumour';
  threadId?: string;
}

export interface OverflowEvent {
  fromId: string;
  toId: string | null; // null = spilled with no route
  amount: number;
  spilled: number;
}

export interface TurnLog {
  turn: number; // 1-based
  surgeActive: boolean;
  nodes: Record<string, NodeTurnLog>;
  threads: Record<string, { granted: number; delivered: number }>;
  disturbances: { id: string; kind: 'storm' | 'flood-surge'; affected: string[] }[];
  overflowEvents: OverflowEvent[];
  packetEvents: PacketEvent[];
}

export interface ObjectiveResult {
  objective: Objective;
  met: boolean;
  perTarget: Record<string, number | string | boolean>;
}

export type Philosophy = 'resilience' | 'output' | 'ecology';

export interface SimResult {
  seed: number;
  variantIndex: number; // storm variant picked (0 when no storm)
  logs: TurnLog[];
  objectiveResults: ObjectiveResult[];
  success: boolean;
  headline: string;
  descriptorLines: { label: string; word: string }[];
  classification?: Philosophy; // P8 only
}

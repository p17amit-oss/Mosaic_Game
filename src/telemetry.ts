// Local-only telemetry (§11): append-only event log, in-memory and mirrored to
// localStorage, plus a per-puzzle summary. Nothing about identity or device.

export type TelemetryEventName =
  | 'prototype_started'
  | 'puzzle_started'
  | 'tool_selected'
  | 'thread_drag_started'
  | 'thread_created'
  | 'thread_redirected'
  | 'thread_strength_changed'
  | 'protection_placed'
  | 'undo_used'
  | 'reset_used'
  | 'simulation_started'
  | 'simulation_completed'
  | 'objective_achieved'
  | 'objective_failed'
  | 'hint_requested'
  | 'causal_replay_viewed'
  | 'alternative_solution_attempted'
  | 'puzzle_completed'
  | 'puzzle_abandoned'
  | 'prototype_completed';

export interface TelemetryEvent {
  name: TelemetryEventName;
  sessionId: string;
  puzzleId: string | null;
  attempt: number;
  tMs: number;
  payload: Record<string, unknown>;
}

export interface PuzzleSummary {
  puzzleId: string;
  time_before_first_action: number | null;
  action_sequence: string[];
  simulation_count: number;
  hint_level_reached: number;
  solution_configuration: unknown;
  completion_time: number | null;
  objective_states: Record<string, boolean> | null;
}

const EVENTS_KEY = 'flowlab_events';
const SUMMARY_KEY = 'flowlab_summaries';

let sessionId = '';
let sessionStart = 0;
let events: TelemetryEvent[] = [];
let summaries: Record<string, PuzzleSummary> = {};
let puzzleStartedAt: Record<string, number> = {};

const ACTION_EVENTS: TelemetryEventName[] = [
  'thread_created',
  'thread_redirected',
  'thread_strength_changed',
  'protection_placed',
  'undo_used',
  'reset_used',
];

function persist(): void {
  try {
    localStorage.setItem(EVENTS_KEY, JSON.stringify(events));
    localStorage.setItem(SUMMARY_KEY, JSON.stringify(summaries));
  } catch {
    // localStorage unavailable (private mode etc.) — keep in-memory only
  }
}

export function startSession(id: string): void {
  sessionId = id;
  sessionStart = Date.now();
  events = [];
  summaries = {};
  puzzleStartedAt = {};
  track('prototype_started', null, 0, {});
}

function summaryFor(puzzleId: string): PuzzleSummary {
  if (!summaries[puzzleId]) {
    summaries[puzzleId] = {
      puzzleId,
      time_before_first_action: null,
      action_sequence: [],
      simulation_count: 0,
      hint_level_reached: 0,
      solution_configuration: null,
      completion_time: null,
      objective_states: null,
    };
  }
  return summaries[puzzleId];
}

export function track(
  name: TelemetryEventName,
  puzzleId: string | null,
  attempt: number,
  payload: Record<string, unknown>,
): void {
  if (!sessionId) return;
  const tMs = Date.now() - sessionStart;
  events.push({ name, sessionId, puzzleId, attempt, tMs, payload });

  if (puzzleId) {
    const s = summaryFor(puzzleId);
    if (name === 'puzzle_started') puzzleStartedAt[puzzleId] = tMs;
    if (ACTION_EVENTS.includes(name)) {
      s.action_sequence.push(name);
      if (s.time_before_first_action === null && puzzleStartedAt[puzzleId] !== undefined) {
        s.time_before_first_action = tMs - puzzleStartedAt[puzzleId];
      }
    }
    if (name === 'simulation_started') {
      s.simulation_count += 1;
      if (payload.solution_configuration !== undefined) {
        s.solution_configuration = payload.solution_configuration;
      }
    }
    if (name === 'simulation_completed' && payload.objective_states !== undefined) {
      s.objective_states = payload.objective_states as Record<string, boolean>;
    }
    if (name === 'hint_requested') {
      s.hint_level_reached = Math.max(s.hint_level_reached, Number(payload.level ?? 0));
    }
    if (name === 'puzzle_completed' && puzzleStartedAt[puzzleId] !== undefined) {
      s.completion_time = tMs - puzzleStartedAt[puzzleId];
    }
  }
  persist();
}

export function exportSessionJson(): string {
  return JSON.stringify(
    {
      sessionId,
      exportedAtMs: Date.now() - sessionStart,
      events,
      puzzleSummaries: summaries,
    },
    null,
    2,
  );
}

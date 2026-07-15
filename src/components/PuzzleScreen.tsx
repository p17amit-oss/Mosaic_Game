// Puzzle screen: header (title, objective, objective icons, hint button),
// diorama center, toolbar bottom. Owns plan editing, playback, hints, the
// result panel, and causal replay. All rules live in the engine.

import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type {
  Plan,
  PlanThread,
  PuzzleDefinition,
  SimResult,
  TurnLog,
} from '../engine/types';
import {
  applyConnect,
  applyRedirect,
  applyShield,
  applyStrengthen,
  initialPlan,
} from '../engine/plan';
import { simulate } from '../engine/simulate';
import { classifyDelta, PHILOSOPHY_COPY } from '../engine/classify';
import { randomSeed } from '../engine/prng';
import { Diorama } from './Diorama';
import { STRINGS } from '../ui/strings';
import { track } from '../telemetry';
import * as audio from '../audio';

const TURN_MS = 1100;
const REPLAY_MS = Math.round(TURN_MS / 0.6);
const REPLAY_PAUSE_MS = 2600;

// Inspect is active from Puzzle 4 (The Working Mill) onward — puzzles simple
// enough not to need it (P1–P3) are left untouched.
const INSPECT_PUZZLE_IDS = new Set(['p4', 'p5', 'p6', 'p7', 'p8']);

type Mode = 'edit' | 'running' | 'result' | 'replay';

interface PS {
  plan: Plan;
  undoStack: Plan[];
  mode: Mode;
  sim: SimResult | null;
  playTurn: number;
  speed: 1 | 2;
  hasRun: boolean;
  failedRuns: number;
  solvedOnce: boolean;
  attempt: number;
  hintLevel: number;
  hintOpenKey: number; // >0 while the hint panel is open; changes retrigger highlights
}

type Act =
  | { type: 'edit'; plan: Plan }
  | { type: 'undo' }
  | { type: 'reset'; plan: Plan }
  | { type: 'run'; sim: SimResult }
  | { type: 'tick' }
  | { type: 'finish' }
  | { type: 'adjust' }
  | { type: 'replay' }
  | { type: 'replayDone' }
  | { type: 'hint' }
  | { type: 'hintClose' }
  | { type: 'speed' };

function reducer(s: PS, a: Act): PS {
  switch (a.type) {
    case 'edit':
      return { ...s, plan: a.plan, undoStack: [...s.undoStack, s.plan] };
    case 'undo': {
      if (!s.undoStack.length || s.mode === 'running') return s;
      const undoStack = [...s.undoStack];
      const plan = undoStack.pop()!;
      return { ...s, plan, undoStack };
    }
    case 'reset':
      return { ...s, plan: a.plan, undoStack: [...s.undoStack, s.plan], mode: 'edit', hintOpenKey: 0 };
    case 'run':
      return { ...s, sim: a.sim, mode: 'running', playTurn: 0, attempt: s.attempt + 1, hintOpenKey: 0 };
    case 'tick':
      return { ...s, playTurn: s.playTurn + 1 };
    case 'finish': {
      const success = s.sim?.success ?? false;
      return {
        ...s,
        mode: 'result',
        hasRun: true,
        failedRuns: success ? s.failedRuns : s.failedRuns + 1,
        solvedOnce: s.solvedOnce || success,
      };
    }
    case 'adjust':
      return { ...s, mode: 'edit' };
    case 'replay':
      return { ...s, mode: 'replay', playTurn: 0 };
    case 'replayDone':
      return { ...s, mode: 'result' };
    case 'hint': {
      const cap = s.failedRuns >= 2 ? 4 : 3; // L4 only after ≥ 2 failed runs
      const next = Math.min(s.hintLevel + 1, cap);
      return { ...s, hintLevel: next, hintOpenKey: s.hintOpenKey + 1 };
    }
    case 'hintClose':
      return { ...s, hintOpenKey: 0 };
    case 'speed':
      return { ...s, speed: s.speed === 1 ? 2 : 1 };
  }
}

// ---------------------------------------------------------------------------
// Causal replay focus: the first major threshold event and the upstream chain
// that caused it (largest incoming flows from the TurnLog). Highlights only
// what already happened — never a solution.
// ---------------------------------------------------------------------------
function computeReplayFocus(
  sim: SimResult,
  plan: Plan,
): { pauseTurn: number; ids: Set<string> } | null {
  for (const log of sim.logs) {
    const sorted = Object.entries(log.nodes).sort(([a], [b]) => (a < b ? -1 : 1));
    for (const key of ['flooded', 'stormHit', 'stressed', 'deficit'] as const) {
      const hit = sorted.find(([, nl]) => nl[key]);
      if (hit) return { pauseTurn: log.turn - 1, ids: upstreamChain(hit[0], log, plan) };
    }
    const rumourBelieved = log.packetEvents.find(
      (e) => e.kind === 'believe' && e.resource === 'rumour',
    );
    if (rumourBelieved) {
      return { pauseTurn: log.turn - 1, ids: upstreamChain(rumourBelieved.nodeId, log, plan) };
    }
  }
  return null;
}

function upstreamChain(nodeId: string, log: TurnLog, plan: Plan): Set<string> {
  const ids = new Set<string>([nodeId]);
  let current = nodeId;
  for (let depth = 0; depth < 6; depth++) {
    const ov = log.overflowEvents.find((e) => e.toId === current);
    if (ov) {
      ids.add(ov.fromId);
      current = ov.fromId;
      continue;
    }
    const packetIn = log.packetEvents.find(
      (e) => (e.kind === 'arrive' || e.kind === 'believe') && e.nodeId === current && e.threadId,
    );
    if (packetIn?.threadId) {
      const t = plan.threads.find((th) => th.id === packetIn.threadId);
      if (t) {
        ids.add(t.id);
        ids.add(t.sourceId);
        current = t.sourceId;
        continue;
      }
    }
    const incoming = plan.threads.filter((t) => t.active && t.destinationId === current);
    let best: PlanThread | null = null;
    let bestVal = 0;
    for (const t of incoming) {
      const v = log.threads[t.id]?.delivered ?? 0;
      if (v > bestVal) {
        best = t;
        bestVal = v;
      }
    }
    if (!best) {
      // A starving node: show its supplier and the competing flow that won.
      const first = incoming[0];
      if (first) {
        ids.add(first.id);
        ids.add(first.sourceId);
        const competing = plan.threads
          .filter((t) => t.active && t.sourceId === first.sourceId && t.destinationId !== current)
          .sort((a, b) => (log.threads[b.id]?.granted ?? 0) - (log.threads[a.id]?.granted ?? 0))[0];
        if (competing) {
          ids.add(competing.id);
          ids.add(competing.destinationId);
        }
      }
      break;
    }
    ids.add(best.id);
    ids.add(best.sourceId);
    current = best.sourceId;
  }
  return ids;
}

// ---------------------------------------------------------------------------

export interface PuzzleScreenProps {
  puzzle: PuzzleDefinition;
  puzzleIndex: number;
  total: number;
  reduced: boolean;
  baseSeed: number | null; // fixed via ?seed= for reproducible sessions
  onNext: () => void;
}

export function PuzzleScreen({ puzzle, puzzleIndex, total, reduced, baseSeed, onNext }: PuzzleScreenProps) {
  const [state, dispatch] = useReducer(reducer, puzzle, (p) => ({
    plan: initialPlan(p),
    undoStack: [],
    mode: 'edit' as Mode,
    sim: null,
    playTurn: 0,
    speed: 1 as const,
    hasRun: false,
    failedRuns: 0,
    solvedOnce: false,
    attempt: 0,
    hintLevel: 0,
    hintOpenKey: 0,
  }));
  const [muted, setMutedState] = useState(audio.isMuted());
  const [vignette, setVignette] = useState(puzzle.id === 'p2');
  const [onboard, setOnboard] = useState<0 | 1 | 2>(0); // p1: 1 = ghost demo, 2 = + copy
  const interactedRef = useRef(false);

  const { mode, plan, sim, playTurn, speed } = state;

  useEffect(() => {
    track('puzzle_started', puzzle.id, state.attempt, { index: puzzleIndex });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [puzzle.id]);

  // Leaving the page mid-puzzle counts as abandonment (localStorage mirror is
  // synchronous, so the event survives the unload).
  const solvedRef = useRef(false);
  solvedRef.current = state.solvedOnce;
  useEffect(() => {
    const onUnload = () => {
      if (!solvedRef.current) track('puzzle_abandoned', puzzle.id, 0, {});
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [puzzle.id]);

  // ---- playback ------------------------------------------------------------
  useEffect(() => {
    if (mode !== 'running' || !sim) return;
    if (playTurn >= sim.logs.length - 1) {
      const t = setTimeout(() => dispatch({ type: 'finish' }), (TURN_MS + 300) / speed);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => dispatch({ type: 'tick' }), TURN_MS / speed);
    return () => clearTimeout(t);
  }, [mode, playTurn, speed, sim]);

  const replayFocus = useMemo(
    () => (sim ? computeReplayFocus(sim, plan) : null),
    [sim, plan],
  );

  useEffect(() => {
    if (mode !== 'replay' || !sim) return;
    if (playTurn >= sim.logs.length - 1) {
      const t = setTimeout(() => dispatch({ type: 'replayDone' }), REPLAY_MS);
      return () => clearTimeout(t);
    }
    const hold = replayFocus && playTurn === replayFocus.pauseTurn ? REPLAY_PAUSE_MS : 0;
    const t = setTimeout(() => dispatch({ type: 'tick' }), REPLAY_MS + hold);
    return () => clearTimeout(t);
  }, [mode, playTurn, sim, replayFocus]);

  // storm cue + finish cue
  useEffect(() => {
    if (mode !== 'running' || !sim) return;
    const log = sim.logs[playTurn];
    if (log?.disturbances.some((d) => d.kind === 'storm')) audio.cueStorm();
  }, [mode, playTurn, sim]);

  useEffect(() => {
    if (mode !== 'result' || !sim) return;
    if (sim.success) audio.cueObjectiveMet();
    track('simulation_completed', puzzle.id, state.attempt, {
      success: sim.success,
      seed: sim.seed,
      variant: sim.variantIndex,
      objective_states: Object.fromEntries(
        sim.objectiveResults.map((o) => [o.objective.id, o.met]),
      ),
    });
    for (const o of sim.objectiveResults) {
      track(o.met ? 'objective_achieved' : 'objective_failed', puzzle.id, state.attempt, {
        objectiveId: o.objective.id,
        mandatory: o.objective.mandatory,
      });
    }
    if (sim.success) {
      track('puzzle_completed', puzzle.id, state.attempt, {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // ---- P1 onboarding: inactivity ghost at 5 s, copy at 10 s ------------------
  useEffect(() => {
    if (puzzle.id !== 'p1' || mode !== 'edit') {
      setOnboard(0);
      return;
    }
    if (plan.threads.some((t) => t.active) || interactedRef.current) {
      setOnboard(0);
      return;
    }
    const t1 = setTimeout(() => setOnboard(1), 5000);
    const t2 = setTimeout(() => setOnboard(2), 10000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [puzzle.id, mode, plan]);

  // ---- editing callbacks ------------------------------------------------------
  const edit = (next: Plan | null, event: 'thread_created' | 'thread_redirected' | 'thread_strength_changed' | 'protection_placed', payload: Record<string, unknown>) => {
    if (!next) return;
    dispatch({ type: 'edit', plan: next });
    track(event, puzzle.id, state.attempt, payload);
    audio.cueSnap();
    audio.haptic(15);
  };

  const run = () => {
    if (mode === 'running') return;
    const seed = baseSeed !== null ? baseSeed + state.attempt : randomSeed();
    const result = simulate(puzzle, plan, seed);
    if (state.solvedOnce) track('alternative_solution_attempted', puzzle.id, state.attempt + 1, {});
    track('simulation_started', puzzle.id, state.attempt + 1, {
      seed,
      solution_configuration: {
        threads: plan.threads
          .filter((t) => t.active)
          .map((t) => ({ id: t.id, from: t.sourceId, to: t.destinationId, level: t.level })),
        shields: plan.shields,
      },
    });
    audio.cueRunStart();
    dispatch({ type: 'run', sim: result });
  };

  // ---- derived view state -------------------------------------------------------
  const visibleLog: TurnLog | null =
    (mode === 'running' || mode === 'replay') && sim
      ? sim.logs[playTurn]
      : mode === 'result' && sim
        ? sim.logs[sim.logs.length - 1]
        : null;

  const hint = state.hintOpenKey > 0 && state.hintLevel > 0 ? puzzle.hints[state.hintLevel - 1] : null;

  const replayPaused = mode === 'replay' && replayFocus !== null && playTurn === replayFocus.pauseTurn;
  const highlight = replayPaused
    ? { ids: replayFocus!.ids, dim: true }
    : hint
      ? { ids: new Set(hint.targetIds), dim: false }
      : null;

  const ghost =
    hint?.ghost && state.hintLevel >= 3
      ? { ...hint.ghost, animated: state.hintLevel === 4 }
      : onboard >= 1
        ? { sourceId: 'spring', destinationId: 'pool', animated: true }
        : null;

  const glowfin: 'none' | 'jump' | 'home' = useMemo(() => {
    if (puzzle.id !== 'p1' || !sim || mode === 'edit') return 'none';
    const crossIdx = sim.logs.findIndex((l) => l.nodes['pool'].stored >= 8);
    if (crossIdx === -1) return 'none';
    if (mode === 'result') return 'home';
    if (playTurn === crossIdx) return 'jump';
    if (playTurn > crossIdx) return 'home';
    return 'none';
  }, [puzzle.id, sim, mode, playTurn]);

  const surgeTurns = useMemo(() => {
    const marks = new Set<number>();
    for (const d of puzzle.disturbances) {
      for (let t = d.triggerTurn; t < d.triggerTurn + d.durationTurns; t++) marks.add(t);
    }
    return marks;
  }, [puzzle]);

  const classification = puzzle.id === 'p8' && sim?.success ? classifyDelta(plan, sim) : null;

  const objectiveState = (id: string): 'met' | 'missed' | null => {
    if (mode !== 'result' || !sim) return null;
    return sim.objectiveResults.find((o) => o.objective.id === id)!.met ? 'met' : 'missed';
  };

  // ------------------------------------------------------------------------------

  return (
    <div className="puzzle" data-testid={`puzzle-${puzzle.id}`}>
      <header className="puzzle-head">
        <div className="row">
          <div className="puzzle-title">{puzzle.title}</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className="icon-btn"
              aria-label={muted ? STRINGS.muteOn : STRINGS.muteOff}
              onClick={() => {
                audio.setMuted(!muted);
                setMutedState(!muted);
              }}
            >
              {muted ? '×♪' : '♪'}
            </button>
            <button
              className="hint-btn"
              aria-label="Hint"
              data-testid="hint-btn"
              onClick={() => {
                dispatch({ type: 'hint' });
                const cap = state.failedRuns >= 2 ? 4 : 3;
                const level = Math.min(state.hintLevel + 1, cap);
                track('hint_requested', puzzle.id, state.attempt, { level });
              }}
            >
              ?
            </button>
          </div>
        </div>
        <div className="row">
          <div className="objective-line">{puzzle.objectiveLine}</div>
          <div className="objective-icons">
            {puzzle.objectives.map((o) => {
              const st = objectiveState(o.id);
              return (
                <span
                  key={o.id}
                  className={`obj-icon ${o.mandatory ? 'mandatory' : 'optional'}${st ? ` ${st}` : ''}`}
                  title={o.description}
                />
              );
            })}
          </div>
        </div>
      </header>

      <div className="diorama-wrap">
        <Diorama
          puzzle={puzzle}
          plan={plan}
          log={visibleLog}
          turnMs={mode === 'replay' ? REPLAY_MS : TURN_MS / speed}
          interactive={mode === 'edit'}
          reduced={reduced}
          highlight={highlight}
          ghost={ghost}
          showForecast={puzzle.disturbances.some((d) => d.kind === 'storm') && mode === 'edit'}
          glowfin={glowfin}
          inspectEnabled={INSPECT_PUZZLE_IDS.has(puzzle.id)}
          onConnect={(s, d) =>
            edit(applyConnect(puzzle, plan, s, d), 'thread_created', { from: s, to: d })
          }
          onRedirect={(id, d) =>
            edit(applyRedirect(puzzle, plan, id, d), 'thread_redirected', { threadId: id, to: d })
          }
          onStrengthen={(id, level) =>
            edit(applyStrengthen(puzzle, plan, id, level), 'thread_strength_changed', {
              threadId: id,
              level,
            })
          }
          onShield={(id, on) =>
            edit(applyShield(puzzle, plan, id, on), 'protection_placed', { nodeId: id, on })
          }
          onDragStart={(kind) => track('thread_drag_started', puzzle.id, state.attempt, { kind })}
          onAnyPointerDown={() => {
            interactedRef.current = true;
            setOnboard(0);
          }}
        />

        {onboard === 2 && <div className="nudge">{STRINGS.onboardingNudge}</div>}

        {puzzle.id === 'p7' && mode === 'edit' && (
          <div className="nudge" style={{ bottom: 4, fontSize: 12.5, color: 'var(--text-dim)' }}>
            {STRINGS.forecastLabel}
          </div>
        )}
        {puzzle.id === 'p8' && mode === 'edit' && (
          <div className="nudge" style={{ bottom: 4, fontSize: 12.5, color: 'var(--text-dim)' }}>
            {STRINGS.surgeLabel}
          </div>
        )}

        {hint && (
          <div className="hint-panel" onClick={() => dispatch({ type: 'hintClose' })}>
            {hint.text}
            {state.hintLevel === 3 && state.failedRuns < 2 && (
              <div className="sub">{STRINGS.hintLocked}</div>
            )}
          </div>
        )}

        {vignette && (
          <div className="vignette" onClick={() => setVignette(false)}>
            <svg width="120" height="120" viewBox="-60 -60 120 120">
              <circle r={40} fill="none" stroke="#3b5a7e" strokeWidth={2} />
              <circle r={34} fill="rgba(127,216,232,0.4)" />
            </svg>
            <div>{STRINGS.p2Vignette}</div>
          </div>
        )}

        {replayPaused && (
          <div className="replay-banner">
            <span>{STRINGS.replayCauseFound}</span>
          </div>
        )}
        {mode === 'replay' && !replayPaused && (
          <div className="replay-banner">
            <span>{STRINGS.replayTitle}</span>
          </div>
        )}

        {mode === 'result' && sim && (
          <ResultSheet
            puzzle={puzzle}
            sim={sim}
            classification={classification}
            isLast={puzzleIndex === total - 1}
            onNext={onNext}
            onAdjust={() => {
              dispatch({ type: 'adjust' });
              track('tool_selected', puzzle.id, state.attempt, { button: 'adjust_plan' });
            }}
            onReplay={() => {
              dispatch({ type: 'replay' });
              track('causal_replay_viewed', puzzle.id, state.attempt, {});
            }}
            onReset={() => {
              dispatch({ type: 'reset', plan: initialPlan(puzzle) });
              track('reset_used', puzzle.id, state.attempt, {});
            }}
          />
        )}
      </div>

      <footer className="toolbar">
        <div className="turn-dots" data-testid="turn-dots">
          {Array.from({ length: puzzle.turns }, (_, i) => (
            <span
              key={i}
              className={`turn-dot${
                (mode === 'running' || mode === 'replay') && sim
                  ? i < playTurn
                    ? ' done'
                    : i === playTurn
                      ? ' now'
                      : ''
                  : mode === 'result'
                    ? ' done'
                    : ''
              }${surgeTurns.has(i + 1) ? ' surge-mark' : ''}`}
            />
          ))}
          {mode === 'running' && state.hasRun && (
            <button
              className={`btn small${speed === 2 ? ' primary' : ''}`}
              style={{ marginLeft: 10 }}
              onClick={() => dispatch({ type: 'speed' })}
              data-testid="speed-toggle"
            >
              {STRINGS.speedToggle}
            </button>
          )}
        </div>
        <div className="tool-row">
          {puzzle.tools.map((tool) => (
            <button
              key={tool}
              className="tool-chip"
              onClick={() => track('tool_selected', puzzle.id, state.attempt, { tool })}
              data-testid={`tool-${tool}`}
            >
              {tool === 'connect' && STRINGS.toolConnect}
              {tool === 'redirect' && STRINGS.toolRedirect}
              {tool === 'strengthen' && STRINGS.toolStrengthen}
              {tool === 'protect' && STRINGS.toolProtect}
            </button>
          ))}
          {puzzle.tools.includes('protect') && mode === 'edit' && (
            <ShieldTray
              free={puzzle.shieldsAvailable - plan.shields.length}
            />
          )}
        </div>
        <div className="action-row">
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn small"
              disabled={mode !== 'edit' || state.undoStack.length === 0}
              onClick={() => {
                dispatch({ type: 'undo' });
                track('undo_used', puzzle.id, state.attempt, {});
              }}
              data-testid="undo-btn"
            >
              {STRINGS.undo}
            </button>
            <button
              className="btn small"
              disabled={mode !== 'edit'}
              onClick={() => {
                dispatch({ type: 'reset', plan: initialPlan(puzzle) });
                track('reset_used', puzzle.id, state.attempt, {});
              }}
              data-testid="reset-btn"
            >
              {STRINGS.reset}
            </button>
          </div>
          <button
            className="btn primary"
            disabled={mode !== 'edit'}
            onClick={run}
            data-testid="run-btn"
          >
            {STRINGS.run}
          </button>
        </div>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------------------

function ShieldTray({ free }: { free: number }) {
  // Visual affordance only: the draggable tokens live inside the SVG diorama.
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginLeft: 'auto' }}>
      <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>{STRINGS.shieldsLeft}</span>
      {Array.from({ length: free }, (_, i) => (
        <div key={i} className="shield-token" data-testid={`shield-token-${i}`} />
      ))}
    </div>
  );
}

function ResultSheet({
  puzzle,
  sim,
  classification,
  isLast,
  onNext,
  onAdjust,
  onReplay,
  onReset,
}: {
  puzzle: PuzzleDefinition;
  sim: SimResult;
  classification: ReturnType<typeof classifyDelta> | null;
  isLast: boolean;
  onNext: () => void;
  onAdjust: () => void;
  onReplay: () => void;
  onReset: () => void;
}) {
  return (
    <div className="sheet" data-testid="result-sheet">
      <h2 data-testid="result-headline">{sim.headline}</h2>
      {sim.descriptorLines.slice(0, 4).map((l) => (
        <div key={l.label} className="descriptor-line">
          <span>{l.label}</span>
          <span className="word">{l.word}</span>
        </div>
      ))}
      {classification && (
        <div className="classify-card" data-testid="classify-card">
          <div className="line">{STRINGS.deltaChoseLine}</div>
          <div className="phil">{PHILOSOPHY_COPY[classification].name}</div>
          <div className="line">{PHILOSOPHY_COPY[classification].line}</div>
          <div className="silhouettes">
            <div className="line" style={{ alignSelf: 'center', fontSize: 11 }}>
              {STRINGS.otherPaths}
            </div>
            <div className="silhouette" />
            <div className="silhouette" />
          </div>
        </div>
      )}
      <div className="buttons">
        {sim.success ? (
          <>
            <button className="btn primary" onClick={onNext} data-testid="next-btn">
              {isLast ? STRINGS.continueBtn : STRINGS.nextPuzzle}
            </button>
            <button className="btn small" onClick={onAdjust} data-testid="try-another-btn">
              {STRINGS.tryAnother}
            </button>
            <button className="btn small" onClick={onReplay} data-testid="see-what-btn">
              {STRINGS.seeWhatHappened}
            </button>
          </>
        ) : (
          <>
            <button className="btn primary" onClick={onAdjust} data-testid="adjust-btn">
              {STRINGS.adjustPlan}
            </button>
            <button className="btn small" onClick={onReplay} data-testid="replay-btn">
              {STRINGS.replayFlow}
            </button>
            <button className="btn small" onClick={onReset} data-testid="reset-sheet-btn">
              {STRINGS.reset}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

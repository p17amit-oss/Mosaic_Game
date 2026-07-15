// The diorama: SVG world, Pointer-Events gestures (mouse + touch identical),
// particles, ghosts, forecasts, shields, and the Glowfin. React renders and
// dispatches; all game rules live in /src/engine.

import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  NodeDef,
  Plan,
  PlanThread,
  PuzzleDefinition,
  TurnLog,
} from '../engine/types';
import {
  canStartConnect,
  legalConnectTargets,
  legalRedirectTargets,
} from '../engine/plan';
import { inspectNode, inspectThread } from '../engine/inspect';

export const VIEW_W = 390;
export const VIEW_H = 560;
const NODE_R = 26;
const SNAP_IDLE = 48;
const SNAP_DRAG = 64;
const HOLD_MS = 150;

export interface DioramaProps {
  puzzle: PuzzleDefinition;
  plan: Plan;
  log: TurnLog | null; // null in edit mode
  turnMs: number;
  interactive: boolean;
  reduced: boolean;
  highlight: { ids: Set<string>; dim: boolean } | null;
  ghost: { sourceId: string; destinationId: string; animated: boolean } | null;
  showForecast: boolean;
  glowfin: 'none' | 'jump' | 'home';
  inspectEnabled: boolean;
  onConnect: (sourceId: string, destinationId: string) => void;
  onRedirect: (threadId: string, destinationId: string) => void;
  onStrengthen: (threadId: string, level: 1 | 2 | 3) => void;
  onShield: (nodeId: string, on: boolean) => void;
  onDragStart: (kind: 'connect' | 'redirect') => void;
  onAnyPointerDown?: () => void;
}

type DragState =
  | { kind: 'connect'; sourceId: string; x: number; y: number }
  | { kind: 'redirect'; threadId: string; x: number; y: number }
  | { kind: 'shield-place'; x: number; y: number }
  | { kind: 'shield-off'; nodeId: string; x: number; y: number }
  | null;

interface PendingPress {
  threadId: string;
  x: number;
  y: number;
  timer: ReturnType<typeof setTimeout>;
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

function anchor(from: { x: number; y: number }, to: { x: number; y: number }, r: number) {
  const d = Math.max(1, dist(from.x, from.y, to.x, to.y));
  return { x: from.x + ((to.x - from.x) / d) * r, y: from.y + ((to.y - from.y) / d) * r };
}

function bezierD(
  a: { x: number; y: number },
  b: { x: number; y: number },
  bendExtra = 0,
): string {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.max(1, Math.hypot(dx, dy));
  const bend = 18 + bendExtra;
  const cx = mx + (-dy / d) * bend;
  const cy = my + (dx / d) * bend;
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

function threadPathD(puzzle: PuzzleDefinition, t: PlanThread, parallelIndex: number, dragEnd?: { x: number; y: number }): string {
  const s = puzzle.nodes.find((n) => n.id === t.sourceId)!;
  const dNode = puzzle.nodes.find((n) => n.id === t.destinationId)!;
  const end = dragEnd ?? dNode.position;
  const a = anchor(s.position, end, NODE_R + 2);
  const b = dragEnd ? dragEnd : anchor(dNode.position, s.position, NODE_R + 6);
  return bezierD(a, b, parallelIndex * 16);
}

// ---------------------------------------------------------------------------

function NodeShape({ node, fillRatio }: { node: NodeDef; fillRatio: number | null }) {
  switch (node.visualShape) {
    case 'rect':
      return (
        <g>
          <rect className="node-shape" x={-27} y={-21} width={54} height={42} rx={11} />
          {node.kind === 'converter' && (
            <g className="millwheel">
              <circle cx={0} cy={0} r={12} fill="none" stroke="#3b5a7e" strokeWidth={2} />
              <path d="M 0 -12 V 12 M -12 0 H 12" stroke="#3b5a7e" strokeWidth={2} />
            </g>
          )}
          {node.decorative && (
            <path d="M -18 0 H -6 M 4 0 H 18" stroke="#33465c" strokeWidth={3} strokeLinecap="round" />
          )}
        </g>
      );
    case 'organic':
      return (
        <path
          className="node-shape"
          d="M -26 4 C -31 -13 -13 -29 3 -24 C 21 -31 33 -13 25 3 C 31 17 12 30 -3 26 C -18 32 -24 18 -26 4 Z"
        />
      );
    case 'figure':
      return (
        <g>
          <circle className="node-shape" cx={0} cy={-13} r={8} />
          <path
            className="node-shape"
            d="M -12 22 C -12 4 -7 -2 0 -2 C 7 -2 12 4 12 22 Z"
          />
        </g>
      );
    default:
      return (
        <g>
          <circle className="node-shape" r={NODE_R} />
          {fillRatio !== null && (
            <circle
              className="store-fill"
              r={Math.max(0, (NODE_R - 4) * Math.sqrt(Math.max(0, Math.min(1, fillRatio))))}
            />
          )}
        </g>
      );
  }
}

// ---------------------------------------------------------------------------

const PARTICLE_POOL = 60;
const SVG_NS = 'http://www.w3.org/2000/svg';

function Particles({
  plan,
  log,
  turnMs,
  reduced,
}: {
  plan: Plan;
  log: TurnLog | null;
  turnMs: number;
  reduced: boolean;
}) {
  const gRef = useRef<SVGGElement>(null);
  const propsRef = useRef({ plan, log, turnMs, reduced });
  propsRef.current = { plan, log, turnMs, reduced };

  useEffect(() => {
    const g = gRef.current;
    if (!g) return;
    const pool: SVGCircleElement[] = [];
    for (let i = 0; i < PARTICLE_POOL; i++) {
      const c = document.createElementNS(SVG_NS, 'circle');
      c.style.display = 'none';
      g.appendChild(c);
      pool.push(c);
    }
    let raf = 0;
    const doc = g.ownerDocument;

    const tick = (now: number) => {
      const { plan, log, turnMs, reduced } = propsRef.current;
      let pi = 0;
      const take = () => (pi < PARTICLE_POOL ? pool[pi++] : null);

      for (const t of plan.threads) {
        if (!t.active) continue;
        const isPacket = t.resource === 'fact' || t.resource === 'rumour';
        let count: number;
        if (!log) {
          count = 1; // edit mode: gentle shimmer so live threads read as live
        } else if (isPacket) {
          count = log.packetEvents.some((e) => e.threadId === t.id) ? 1 : 0;
        } else {
          const f = log.threads[t.id];
          count = f ? Math.min(5, Math.max(f.granted, f.delivered)) : 0;
        }
        if (reduced) count = Math.min(count, 1);
        if (count === 0) continue;
        const pathEl = doc.getElementById(`path-${t.id}`) as SVGPathElement | null;
        if (!pathEl) continue;
        const len = pathEl.getTotalLength();
        const speed = turnMs > 0 ? turnMs : 1100;
        for (let i = 0; i < count; i++) {
          const isTraveller = t.resource === 'traveller';
          const phase = ((now / speed + i / count + (t.id.charCodeAt(2) % 7) / 7) % 1 + 1) % 1;
          const pt = pathEl.getPointAtLength(phase * len);
          const el = take();
          if (!el) break;
          let wob = 0;
          if (t.resource === 'rumour' && !reduced) wob = Math.sin(now / 55 + i * 2.1) * 2.2;
          el.style.display = '';
          el.setAttribute('cx', String(pt.x + wob));
          el.setAttribute('cy', String(pt.y + (t.resource === 'rumour' && !reduced ? Math.cos(now / 47 + i) * 2 : 0)));
          el.setAttribute('r', isPacket ? '3.2' : '2.6');
          el.setAttribute('class', `particle particle-${t.resource}`);
          if (isTraveller) {
            const el2 = take();
            if (el2) {
              const pt2 = pathEl.getPointAtLength(Math.max(0, phase * len - 6));
              el2.style.display = '';
              el2.setAttribute('cx', String(pt2.x));
              el2.setAttribute('cy', String(pt2.y));
              el2.setAttribute('r', '2.2');
              el2.setAttribute('class', 'particle particle-traveller');
            }
          }
        }
      }
      for (; pi < PARTICLE_POOL; pi++) pool[pi].style.display = 'none';
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      for (const c of pool) c.remove();
    };
  }, []);

  return <g ref={gRef} pointerEvents="none" />;
}

// ---------------------------------------------------------------------------

export function Diorama(props: DioramaProps) {
  const {
    puzzle,
    plan,
    log,
    interactive,
    reduced,
    highlight,
    ghost,
    showForecast,
    glowfin,
    inspectEnabled,
  } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<DragState>(null);
  const pendingRef = useRef<PendingPress | null>(null);
  const [chip, setChip] = useState<{ threadId: string; x: number; y: number } | null>(null);
  const [lockAt, setLockAt] = useState<{ x: number; y: number } | null>(null);
  const [ripple, setRipple] = useState<{ x: number; y: number; key: number } | null>(null);
  const [shake, setShake] = useState<{ d: string; key: number } | null>(null);
  const [inspectPopover, setInspectPopover] = useState<{
    kind: 'node' | 'thread';
    x: number;
    y: number;
    text: string;
  } | null>(null);
  const nodeTapRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const dragRef = useRef<DragState>(null);
  dragRef.current = drag;

  const nodeById = useMemo(() => {
    const m = new Map<string, NodeDef>();
    for (const n of puzzle.nodes) m.set(n.id, n);
    return m;
  }, [puzzle]);

  const toSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current!;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  };

  const clearPending = () => {
    if (pendingRef.current) {
      clearTimeout(pendingRef.current.timer);
      pendingRef.current = null;
    }
  };

  // Legal targets pulse while a drag is live.
  const legalTargets = useMemo(() => {
    if (!drag) return new Set<string>();
    if (drag.kind === 'connect') return new Set(legalConnectTargets(puzzle, plan, drag.sourceId));
    if (drag.kind === 'redirect') return new Set(legalRedirectTargets(puzzle, plan, drag.threadId));
    if (drag.kind === 'shield-place') {
      return new Set(
        puzzle.nodes.filter((n) => n.shieldable && !plan.shields.includes(n.id)).map((n) => n.id),
      );
    }
    return new Set<string>();
  }, [drag, puzzle, plan]);

  const nearestNode = (x: number, y: number, among: Set<string>, radius: number): string | null => {
    let best: string | null = null;
    let bestD = radius;
    for (const id of among) {
      const n = nodeById.get(id);
      if (!n) continue;
      const d = dist(x, y, n.position.x, n.position.y);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  };

  // ---- pointer handlers ----------------------------------------------------

  const startConnectDrag = (nodeId: string, e: React.PointerEvent) => {
    if (!interactive || !canStartConnect(puzzle, plan, nodeId)) return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    const p = toSvg(e.clientX, e.clientY);
    setChip(null);
    setInspectPopover(null);
    setDrag({ kind: 'connect', sourceId: nodeId, x: p.x, y: p.y });
    props.onDragStart('connect');
  };

  const pressThread = (thread: PlanThread, e: React.PointerEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    const p = toSvg(e.clientX, e.clientY);
    setChip(null);
    setInspectPopover(null);
    clearPending();
    const timer = setTimeout(() => {
      pendingRef.current = null;
      if (thread.locked || !thread.editable) {
        // Locked threads show a lock glyph on long-press and refuse silently.
        setLockAt({ x: p.x, y: p.y - 18 });
        setTimeout(() => setLockAt(null), 900);
        return;
      }
      if (puzzle.tools.includes('redirect')) {
        setDrag({ kind: 'redirect', threadId: thread.id, x: p.x, y: p.y });
        props.onDragStart('redirect');
      }
    }, HOLD_MS);
    pendingRef.current = { threadId: thread.id, x: p.x, y: p.y, timer };
  };

  const pressDome = (nodeId: string, e: React.PointerEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    const p = toSvg(e.clientX, e.clientY);
    setInspectPopover(null);
    setDrag({ kind: 'shield-off', nodeId, x: p.x, y: p.y });
  };

  const pressShieldToken = (e: React.PointerEvent) => {
    if (!interactive) return;
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    const p = toSvg(e.clientX, e.clientY);
    setInspectPopover(null);
    setDrag({ kind: 'shield-place', x: p.x, y: p.y });
  };

  const onNodeTapDown = (nodeId: string, e: React.PointerEvent) => {
    if (!inspectEnabled || !interactive) return;
    const p = toSvg(e.clientX, e.clientY);
    nodeTapRef.current = { id: nodeId, x: p.x, y: p.y };
  };

  const onNodeTapUp = (node: NodeDef, e: React.PointerEvent) => {
    if (!inspectEnabled || !interactive) return;
    const started = nodeTapRef.current;
    nodeTapRef.current = null;
    if (!started || started.id !== node.id || dragRef.current) return;
    const p = toSvg(e.clientX, e.clientY);
    if (dist(p.x, p.y, started.x, started.y) > 10) return; // moved too far: a drag, not a tap
    setInspectPopover({
      kind: 'node',
      x: node.position.x,
      y: node.position.y,
      text: inspectNode(puzzle, plan, node.id),
    });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = toSvg(e.clientX, e.clientY);
    const pending = pendingRef.current;
    if (pending && dist(p.x, p.y, pending.x, pending.y) > 10) clearPending();
    if (dragRef.current) {
      setDrag({ ...dragRef.current, x: p.x, y: p.y } as DragState);
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const p = toSvg(e.clientX, e.clientY);
    const pending = pendingRef.current;
    if (pending) {
      // released before the hold: a tap. Strengthen chip if applicable, inspect readout if enabled.
      clearPending();
      const t = plan.threads.find((th) => th.id === pending.threadId);
      if (t) {
        const willChip = t.strengthenable && puzzle.tools.includes('strengthen');
        if (willChip) setChip({ threadId: t.id, x: pending.x, y: pending.y });
        if (inspectEnabled) {
          setInspectPopover({
            kind: 'thread',
            x: pending.x,
            y: pending.y - (willChip ? 40 : 0),
            text: inspectThread(puzzle, plan, t.id),
          });
        }
      }
      return;
    }
    const d = dragRef.current;
    if (!d) return;
    setDrag(null);
    if (d.kind === 'connect') {
      const target = nearestNode(p.x, p.y, legalTargets, SNAP_DRAG);
      if (target) {
        props.onConnect(d.sourceId, target);
        const tn = nodeById.get(target)!;
        setRipple({ x: tn.position.x, y: tn.position.y, key: Date.now() });
        setTimeout(() => setRipple(null), 650);
      } else {
        const s = nodeById.get(d.sourceId)!;
        setShake({ d: bezierD(anchor(s.position, p, NODE_R + 2), p), key: Date.now() });
        setTimeout(() => setShake(null), 320);
      }
    } else if (d.kind === 'redirect') {
      const target = nearestNode(p.x, p.y, legalTargets, SNAP_DRAG);
      if (target) {
        props.onRedirect(d.threadId, target);
        const tn = nodeById.get(target)!;
        setRipple({ x: tn.position.x, y: tn.position.y, key: Date.now() });
        setTimeout(() => setRipple(null), 650);
      }
    } else if (d.kind === 'shield-place') {
      const target = nearestNode(p.x, p.y, legalTargets, SNAP_DRAG);
      if (target) props.onShield(target, true);
    } else if (d.kind === 'shield-off') {
      const n = nodeById.get(d.nodeId)!;
      if (dist(p.x, p.y, n.position.x, n.position.y) > SNAP_IDLE) props.onShield(d.nodeId, false);
    }
  };

  const onPointerCancel = () => {
    clearPending();
    setDrag(null);
  };

  useEffect(() => () => clearPending(), []);

  // ---- render helpers --------------------------------------------------------

  const parallelIndex = (t: PlanThread): number => {
    const siblings = plan.threads.filter(
      (o) => o.active && o.sourceId === t.sourceId && o.destinationId === t.destinationId,
    );
    return siblings.length > 1 ? siblings.findIndex((o) => o.id === t.id) : 0;
  };

  const threadClass = (t: PlanThread): string => {
    const classes = ['thread-path', `res-${t.resource}`];
    if (t.overflow) classes.push('overflow');
    if (highlight?.ids.has(t.id)) classes.push(highlight.dim ? 'causal-bright' : 'hint-glow');
    else if (highlight?.dim) classes.push('dimmed');
    return classes.join(' ');
  };

  const nodeClass = (n: NodeDef): string => {
    const classes = ['node'];
    const nl = log?.nodes[n.id];
    if (nl) {
      classes.push(nl.state);
      if (nl.deficit) classes.push('dry');
      if (nl.stormHit) classes.push('storm-hit');
      if (nl.belief) classes.push(`belief-${nl.belief}`);
    }
    if (legalTargets.has(n.id)) classes.push('legal-target');
    if (highlight?.ids.has(n.id)) classes.push(highlight.dim ? 'causal-bright' : 'hint-glow');
    else if (highlight?.dim) classes.push('dimmed');
    return classes.join(' ');
  };

  const handlePos = (n: NodeDef) => {
    const targets = legalConnectTargets(puzzle, plan, n.id)
      .map((id) => nodeById.get(id)!)
      .filter(Boolean);
    const cx = targets.length
      ? targets.reduce((s, t) => s + t.position.x, 0) / targets.length
      : n.position.x + 40;
    const cy = targets.length
      ? targets.reduce((s, t) => s + t.position.y, 0) / targets.length
      : n.position.y + 40;
    return anchor(n.position, { x: cx, y: cy }, NODE_R + 6);
  };

  const storm = puzzle.disturbances.find((d) => d.kind === 'storm');
  const chipThread = chip ? plan.threads.find((t) => t.id === chip.threadId) : null;

  const p1Pool = puzzle.id === 'p1' ? nodeById.get('pool') : undefined;

  return (
    <svg
      ref={svgRef}
      className="diorama"
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      preserveAspectRatio="xMidYMid meet"
      onPointerDown={() => {
        setChip(null);
        setInspectPopover(null);
        props.onAnyPointerDown?.();
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      data-testid="diorama"
    >
      {/* storm forecast overlays (P7): both paths, crossing at the mill */}
      {showForecast && storm && (
        <g>
          {storm.variants.map((v, i) => {
            const pts = v.affectedNodeIds.map((id) => nodeById.get(id)!.position);
            const entry = { x: i === 0 ? -12 : VIEW_W + 12, y: 24 };
            const exit = { x: i === 0 ? VIEW_W + 12 : -12, y: VIEW_H - 40 };
            const all = [entry, ...pts, exit];
            let d = `M ${all[0].x} ${all[0].y}`;
            for (let k = 1; k < all.length; k++) {
              const prev = all[k - 1];
              const cur = all[k];
              d += ` Q ${(prev.x + cur.x) / 2 + (k % 2 ? 26 : -26)} ${(prev.y + cur.y) / 2} ${cur.x} ${cur.y}`;
            }
            return (
              <path
                key={v.affectedNodeIds.join('-')}
                className="forecast-path"
                d={d}
                stroke={i === 0 ? 'var(--warn)' : 'var(--rumour)'}
              />
            );
          })}
        </g>
      )}

      {/* threads */}
      {plan.threads
        .filter((t) => t.active)
        .map((t) => {
          const grabbed = drag?.kind === 'redirect' && drag.threadId === t.id;
          const d = threadPathD(puzzle, t, parallelIndex(t));
          const width = 1.6 + t.capacityPerLevel[t.level - 1] * 0.75;
          return (
            <g key={t.id}>
              {grabbed ? (
                <>
                  <path className={`thread-path ghost res-${t.resource}`} d={d} strokeWidth={width} />
                  <path
                    className={`thread-path res-${t.resource}`}
                    d={threadPathD(puzzle, t, 0, { x: drag.x, y: drag.y })}
                    strokeWidth={width}
                  />
                </>
              ) : (
                <path id={`path-${t.id}`} className={threadClass(t)} d={d} strokeWidth={width} />
              )}
              {interactive && !grabbed && (
                <path
                  className="thread-hit"
                  d={d}
                  onPointerDown={(e) => pressThread(t, e)}
                  data-testid={`thread-${t.id}`}
                />
              )}
            </g>
          );
        })}

      {/* live connect drag */}
      {drag?.kind === 'connect' && (
        <path
          className="thread-path"
          d={bezierD(
            anchor(nodeById.get(drag.sourceId)!.position, drag, NODE_R + 2),
            drag,
          )}
          strokeWidth={3.4}
        />
      )}

      {/* invalid-release dissolve */}
      {shake && <path key={shake.key} className="thread-path shaking" d={shake.d} strokeWidth={3} />}

      {/* hint / demo ghost */}
      {ghost && (
        <g pointerEvents="none">
          <path
            className="thread-path ghost"
            d={bezierD(
              anchor(nodeById.get(ghost.sourceId)!.position, nodeById.get(ghost.destinationId)!.position, NODE_R + 2),
              anchor(nodeById.get(ghost.destinationId)!.position, nodeById.get(ghost.sourceId)!.position, NODE_R + 6),
            )}
            strokeWidth={3.5}
          />
          {ghost.animated && !reduced && (
            <circle r={5} fill="var(--thread)" opacity={0.9}>
              <animateMotion
                dur="1.7s"
                repeatCount="indefinite"
                path={bezierD(
                  anchor(nodeById.get(ghost.sourceId)!.position, nodeById.get(ghost.destinationId)!.position, NODE_R + 2),
                  anchor(nodeById.get(ghost.destinationId)!.position, nodeById.get(ghost.sourceId)!.position, NODE_R + 6),
                )}
              />
            </circle>
          )}
        </g>
      )}

      <Particles plan={plan} log={log} turnMs={props.turnMs} reduced={reduced} />

      {/* nodes */}
      {puzzle.nodes.map((n) => {
        const nl = log?.nodes[n.id];
        const fillRatio =
          n.kind === 'store' && n.storageCapacity
            ? (nl ? nl.stored : n.initialStored ?? 0) / n.storageCapacity
            : null;
        const shielded = plan.shields.includes(n.id);
        return (
          <g
            key={n.id}
            className={nodeClass(n)}
            transform={`translate(${n.position.x} ${n.position.y})`}
            data-testid={`node-${n.id}`}
            onPointerDown={(e) => onNodeTapDown(n.id, e)}
            onPointerUp={(e) => onNodeTapUp(n, e)}
          >
            <g className="node-body">
              <NodeShape node={n} fillRatio={fillRatio} />
            </g>
            <text className="node-label" y={NODE_R + 16}>
              {n.label}
            </text>
            {shielded && (
              <path
                className="shield-dome"
                d={`M ${-NODE_R - 8} 6 A ${NODE_R + 8} ${NODE_R + 8} 0 0 1 ${NODE_R + 8} 6 Z`}
                onPointerDown={(e) => pressDome(n.id, e)}
                data-testid={`dome-${n.id}`}
              />
            )}
            {interactive && canStartConnect(puzzle, plan, n.id) && (
              <circle
                className="handle"
                r={7}
                cx={handlePos(n).x - n.position.x}
                cy={handlePos(n).y - n.position.y}
                onPointerDown={(e) => startConnectDrag(n.id, e)}
                data-testid={`handle-${n.id}`}
              />
            )}
          </g>
        );
      })}

      {/* shield tokens: drag one onto a shieldable node */}
      {interactive &&
        puzzle.tools.includes('protect') &&
        Array.from({ length: Math.max(0, puzzle.shieldsAvailable - plan.shields.length) }, (_, i) => (
          <g
            key={`token-${i}`}
            transform={`translate(${VIEW_W / 2 - 24 + i * 48} ${VIEW_H - 24})`}
            onPointerDown={pressShieldToken}
            data-testid={`svg-shield-token-${i}`}
            style={{ cursor: 'grab' }}
          >
            <circle r={19} fill="rgba(127,216,232,0.08)" stroke="rgba(127,216,232,0.35)" strokeDasharray="3 3" />
            <path className="shield-dome" d="M -13 5 A 13 13 0 0 1 13 5 Z" />
          </g>
        ))}

      {/* snap ripple */}
      {ripple && <circle key={ripple.key} className="snap-ripple" cx={ripple.x} cy={ripple.y} r={8} />}

      {/* lock glyph */}
      {lockAt && (
        <g className="lock-glyph" transform={`translate(${lockAt.x} ${lockAt.y})`}>
          <rect x={-7} y={-4} width={14} height={11} rx={2.5} fill="#9db4c4" />
          <path d="M -4 -4 V -8 A 4 4 0 0 1 4 -8 V -4" fill="none" stroke="#9db4c4" strokeWidth={2.2} />
        </g>
      )}

      {/* strengthen chip: tap-and-choose, three levels */}
      {chip && chipThread && (
        <g transform={`translate(${Math.min(Math.max(chip.x, 60), VIEW_W - 60)} ${Math.max(chip.y - 34, 30)})`}>
          {chipThread.capacityPerLevel.map((_, i) => {
            const level = (i + 1) as 1 | 2 | 3;
            const cx = (i - (chipThread.capacityPerLevel.length - 1) / 2) * 42;
            const current = chipThread.level === level;
            return (
              <g
                key={level}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (!current) props.onStrengthen(chipThread.id, level);
                  setChip(null);
                  setInspectPopover(null);
                }}
                data-testid={`chip-l${level}`}
              >
                <circle className={`chip-level${current ? ' current' : ''}`} cx={cx} r={17} />
                <text className={`chip-text${current ? ' current' : ''}`} x={cx} y={4.5}>
                  {['I', 'II', 'III'][i]}
                </text>
              </g>
            );
          })}
        </g>
      )}

      {/* floating shield during placement drags */}
      {drag?.kind === 'shield-place' && (
        <path
          className="shield-dome"
          d={`M ${drag.x - 22} ${drag.y + 8} A 22 22 0 0 1 ${drag.x + 22} ${drag.y + 8} Z`}
          pointerEvents="none"
        />
      )}
      {drag?.kind === 'shield-off' && (
        <path
          className="shield-dome"
          d={`M ${drag.x - 22} ${drag.y + 8} A 22 22 0 0 1 ${drag.x + 22} ${drag.y + 8} Z`}
          pointerEvents="none"
        />
      )}

      {/* Glowfin: the most rewarding animation in the prototype */}
      {glowfin !== 'none' && p1Pool && (
        <g
          className="glowfin"
          transform={`translate(${p1Pool.position.x} ${p1Pool.position.y - 6})`}
        >
          {glowfin === 'jump' && (
            <>
              <g className="glowfin-jump">
                <path
                  className="body"
                  d="M -9 0 C -4 -7 6 -7 10 0 C 6 5 -4 5 -9 0 Z M 10 0 L 16 -5 L 16 5 Z"
                />
                <circle cx={-3} cy={-1.5} r={1.3} fill="#0e1b2c" />
              </g>
              <circle className="snap-ripple" r={8} cy={8} />
              {[0, 1, 2, 3].map((i) => (
                <circle
                  key={i}
                  r={1.6}
                  fill="#ffd98a"
                  opacity={0.9}
                  cx={-20 + i * 12}
                  cy={-30 - (i % 2) * 10}
                >
                  <animate attributeName="opacity" values="0;1;0" dur="1.4s" begin={`${i * 0.15}s`} repeatCount="2" />
                </circle>
              ))}
            </>
          )}
          {glowfin === 'home' && (
            <g className="glowfin-home">
              <path className="body" d="M -7 2 C -3 -3 5 -3 8 2 C 5 6 -3 6 -7 2 Z M 8 2 L 13 -2 L 13 6 Z" />
              <circle cx={-2} cy={1} r={1.1} fill="#0e1b2c" />
            </g>
          )}
        </g>
      )}

      {/* inspect popover: one-line qualitative state, tap a node or thread to see it */}
      {inspectPopover && (
        <foreignObject
          x={Math.min(Math.max(inspectPopover.x - 78, 6), VIEW_W - 162)}
          y={Math.max(inspectPopover.y - 78, 4)}
          width={156}
          height={70}
          pointerEvents="none"
          data-testid="inspect-popover"
        >
          <div className="inspect-popover">{inspectPopover.text}</div>
        </foreignObject>
      )}
    </svg>
  );
}

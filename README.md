# Flow Lab

A playable web prototype of the core mechanic of **Mosaic**: eight self-contained
diorama puzzles where you rewire luminous Threads between Nodes, run a short
visible simulation, and watch consequences propagate — including indirect ones.
Multiple solutions are valid. Failure is informative and never punished.

## How to run

```sh
npm install
npm run dev        # serves the app (Vite)
npm test           # headless Vitest suite (pure engine, no DOM)
npm run build      # type-checks and emits a static, Vercel-ready dist/
npm run preview    # serves the production build
```

Portrait-first: a 390×760 canvas centered inside a device frame on desktop,
fluid on phones. Mouse and touch use identical Pointer-Events gestures.
`?seed=N` on the URL makes a whole session deterministic (playtest affordance).

## Project shape

- `src/engine/` — pure, deterministic simulation. No DOM imports; this is what
  the tests exercise. Turn pipeline (§4 of the brief): disturbances →
  production → weighted allocation → transfer → consumption/thresholds/overflow
  → converters (one-turn latency) → information packets → TurnLog.
- `src/puzzles/*.ts` — all eight puzzles as data (`PuzzleDefinition`).
- `src/components/` — React renders and dispatches; no game rules.
- `src/telemetry.ts` — local-only event log + per-puzzle summaries, exportable
  as JSON from the completion screen. Nothing about identity or device.

## Test summary

55 tests, all passing (`npm test`):

- **Engine**: weighted-allocation splits (including the P4 4/2 and 5/1 cases and
  id-order tie-breaks), grant clamping, storm-variant determinism.
- **Per puzzle**: every intended solution passes; every documented failure
  configuration fails exactly as described (P2's two failure modes, P3's dry
  garden, P4's L1/L3 outcomes, P5's untouched and brute-force collapses, P6's
  timing race and verifier absorption, P7's three shield placements under
  **both** storm seeds, P8's untouched failure).
- **P8**: three structurally different passing plans classify into three
  different philosophies (Ecological Balance / Output / Resilience).
- **Copy rules**: every player-facing string swept against the banned list,
  case-insensitively.

A scripted browser playthrough (Playwright, real pointer gestures) completed
all eight puzzles through the UI with **zero console errors or warnings**.

## Numbers tuned from the brief (and why)

All in P8 — every other puzzle runs on the brief's numbers unchanged:

| Value | Brief | Shipped | Why |
| --- | --- | --- | --- |
| Headwater production | 8 | **10** | With supply 8 against 7+ demand, every rich plan hit the proportional-allocation scramble and the channel/mill starved on floor-division ties. 10 gives intended plans headroom while scarcity still forces trade-offs (full demand is 13). |
| Headwater→Junction capacity | [12] | **[15]** | Must carry the surged production (10 × 1.5) in one turn, or the surge queues at the headwater and the flood narrative breaks. |
| Junction storage capacity | 8 | **20** | Sized so the untouched plan fills the buffer on exactly turn 4 and overflows **only** during the turn 5–6 surge — no pre-surge trickle damage, which would muddy the lesson. |
| Junction initial store | — | **8** | The delta is already running; without a seeded buffer every consumer took a spurious turn-1 deficit that ate Settlement A's health margin. |
| Junction→Wetland / →Channel capacity | [3] | **[2]** | Each consumer needs exactly 2; at 3 the new threads over-requested and stole allocation shares from the mill on ties. |
| Mill output seed (P7 & P8) | — | **3** | Both briefs say the systems are "already running"; seeding the converter's output store makes turn 1 behave that way despite the (spec-locked) one-turn conversion latency. |

P6 node positions were nudged (Tavi, Nara) so no thread curve passes underneath
a node — threads must stay grabbable along their length.

## Judgment calls

- **Relay latency**: a quantity relay forwards what it received the previous
  turn (allocation reads the store as it stood after production). This gives
  P3/P5/P8 their documented arithmetic; windows like "≥ 6 of 8 turns" absorb
  the cold start.
- **P6 packet timing**: every info thread takes one turn to traverse;
  `relayDelay 0` forwards the same turn it receives, `relayDelay 1` holds one
  turn. The race lands rumour turn 3 vs facts turn 4 (the brief sketches 2 vs
  3) — the relative race, which is what the puzzle teaches and the tests lock,
  is identical.
- **Shields vs overflow (P8)**: the brief names a shield on Settlement A as the
  alternative surge mitigation, so a shielded node sheds overflow damage
  entirely (storms still cost it −1). Documented in the engine.
- **Redirect may create parallel threads**: P6's intended solution points both
  of Lumo's threads at Nara, so redirect legality allows a duplicate
  destination (connect still refuses exact duplicates).
- **"There was no right answer."** The brief's P8 card copy contains a banned
  word, so the shipped line avoids it while keeping the sentiment.
- **Overflow received by a store** (P2 wetland/trench) is captured as water;
  received by anything else it damages (−1, or −2 during a surge window).
- `alternative_solution_attempted` fires on any re-run after a puzzle has
  already succeeded, per the telemetry spec.

## 5-line playtest script

1. Open the app, press **Begin**, and complete the first pool without any help — say aloud what you think the glowing dot on the spring is for.
2. In the garden puzzle, try your first instinct; if it fails, use **Replay the flow** and say what you think went wrong before adjusting.
3. On the mill puzzle, tap the river–mill thread and try level III first; read the result panel aloud, then find the version you're happiest with.
4. On the storm puzzle, place both shields before running and explain your reasoning; note whether you felt cheated or informed when the storm chose its path.
5. Finish the delta however feels right, read your philosophy card aloud, then answer the three questions and press **Export session data**.

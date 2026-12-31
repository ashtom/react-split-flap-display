# Comparison: this repo vs `akira02/react-split-flap`

> **Archived snapshot from 2026-06-13.** This records the work and assumptions at that time. See the [current guide](../../README.md) for supported options and defaults.

The two libraries share a name and a basic premise (a split-flap display for
React), but they target different problems. `akira02/react-split-flap` is a
small DOM-based per-character flip component. This repo is a multi-row board
with multiple renderers, imperative line updates, sound, and timing controls
aimed at keeping large displays at 60fps.

This repo is roughly **20× larger** (~2,800 LOC vs ~150).

## Surface area

| | `akira02/react-split-flap` | this repo |
|---|---|---|
| Exports | `SplitFlap`, `LongFlap` | `SplitFlapDisplay` (+ `timeline`/`scene`/`sound`/`utils` helpers) |
| Renderers | DOM only (CSS 3D `rotateX`) | `dom`, `dom-batched`, `dom-fold`, `canvas`, `webgl` (with fallback) |
| Layout | Single row of cells | Multi-row board via `rows` prop |
| Imperative API | none | `setLine` / `setLines` (atomic batch) via ref |
| Sound | none | Synthesized Web Audio "clack" + tunable `FlapSoundParams` + `primeFlapSound()` |
| Icon slot | none | `icon` + `iconPlacement` (row/cell + `beforeChar`) |
| Hidden / highlight columns | none | `hiddenColumns`, `highlightColumns` |
| Theming | `theme="light"/"dark"`, size variants, props for bg/font | CSS variables (`--rsf-cell-width`, `--rsf-face-bg`, `--rsf-highlight-color`, `--rsf-glyph-shift`, …); scales with `font-size` |
| Timing model | single `timing` interval (30/60ms) | `tickMs` + `decelerationTailMs[]` tail, `digitStaggerMs`, `rowStaggerMs`, `launchDelayMs`, `iconPauseMs` |
| Tests / docs | (mostly demo) | 6 node-test suites + [performance-profile.md](performance-profile.md), [renderer_plan.md](renderer_plan.md), [optimization.md](optimization.md) |
| Status | published on npm as `react-split-flap` | Pre-publication snapshot of `0.2.0` |

## Architecture differences

`akira02/react-split-flap` is one DOM element per character with CSS keyframes
driving the flip. Simple and idiomatic React; cost scales with cell count, so
dense boards drop frames.

This repo separates concerns across layers:

- **Planning** — `timeline.ts` produces a per-cell schedule with a fast tick
  followed by a deceleration tail.
- **Layout** — `renderer/scene.ts` computes board geometry, fold pieces, and
  hidden-column gaps.
- **Playback** — `renderer/useFlapDisplay.ts` drives the timeline forward each
  frame.
- **Drawing** — DOM, canvas, or WebGL backends consume the same plan and layout.

That separation is what keeps 1800 cells at 60fps on the canvas/WebGL paths
where the DOM path falls to ~2fps (see
[`performance-profile.md`](./performance-profile.md)).

## Feature gaps

`akira02`'s `LongFlap` (a single flap that flips between arbitrary `ReactNode`
content by ID) has **no analogue** here — `SplitFlapDisplay` is text-only. A
`LongFlap`-style component would be a new addition rather than a change to the
existing board, since the multi-row text model doesn't accommodate per-flap
ReactNode content.

## Naming collision

The unscoped npm name `react-split-flap` is taken by `akira02` (Chiaki.C,
`0.1.7`), and `react-split-flap-display` is taken too — by an unrelated Solari
component from `robonyong` (`0.5.0`, published since 2018). This repo originally
shared the first name, so to avoid both collisions it publishes under a scope as
`@ashtom/react-split-flap-display`. A scope is per-account, so it can't collide
regardless of what unscoped names are taken.

Unscoped alternatives that were free at the time of writing, if a scope is ever
undesirable: `react-split-flap-board`, `split-flap-react`, `react-splitflap`.

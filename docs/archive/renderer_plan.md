# Renderer Plan

> **Archived snapshot from 2026-05-27.** This records the work and assumptions at that time. See the [current guide](../../README.md) for supported options and defaults.

How the split-flap board is drawn and animated is now a first-class, pluggable
choice on the React component (`renderer` prop) rather than something the
library silently decides from board size. This document explains why, captures
the current renderers, and lays out the roadmap for renderers that scale to many
more rows and columns — including GPU paths.

## Why this exists

The 12 × 24 profile ([performance-profile.md](performance-profile.md)) is the controlling evidence:
frames start dropping once roughly **190–200 flip faces animate at the same
time**, and the dominant cost is the browser **compositor** — `Composite/draw`,
`Layerize`, `UpdateDrawProperties`, and paint-artifact-compositor updates.
Scripting, style, and layout are comparatively small.

Every optimization shipped so far (shared rAF scheduler, removed forced reflow,
row staggering, batched dense timeline) attacks the *scripting* axis. That was
never the wall. The wall is the **layer model**: each `.rsf-face` is a
3D-transformed element inside a per-cell `preserve-3d` + `perspective` context
with `backface-visibility: hidden`. During a flip those faces are promoted to
individual compositor layers, and at 288 cells the browser is managing and
re-deriving a layer tree of hundreds of independently transformed surfaces every
frame. This is an `O(active cells)` problem; staggering only rations how many
cells light up at once, which slows the visual wave without removing the cost.

Note on "hardware acceleration": CSS transforms are *already* GPU-composited.
The lever is not "use the GPU" — it is "draw many cells in **few layers / few
draw calls**" so cost stops scaling with cell count. That is what the canvas and
WebGL tiers below are really about.

## Architecture decision

- The renderer is selected explicitly via the `renderer` prop, decoupled from
  board size. The previous `ROW_TIMELINE_CELL_THRESHOLD` auto-switch (216 cells)
  has been removed.
- Default is `"dom"` (the original behavior) so existing callers are unchanged.
- Future renderers are added as new `renderer` values behind the same React API
  and the same accessible container (`role="img"` + `aria-label`; cells are
  `aria-hidden`). A renderer swap must never change the public API or the
  accessible name — only the pixels and the performance envelope.
- Keep a hybrid posture: the DOM renderer stays the recommended default for
  normal boards (beautiful, themeable via CSS variables, accessible). Heavier
  renderers are opt-in for dense boards.

## Current renderers

Both current renderers draw the **same** DOM/CSS flip faces (`rotateX`
keyframes). They differ only in how per-cell ticks are scheduled.

| `renderer`     | Scheduling                                              | Notes |
| -------------- | ------------------------------------------------------- | ----- |
| `dom`          | Each cell tick scheduled independently.                 | Original default path. |
| `dom-batched`  | All ticks due in the same frame are grouped into one batched write; also holds dense icon-overlay frames. | Lower scripting churn on dense boards; identical visuals. |

Because both are the DOM `rotateX` technique, neither changes the compositor
layer model — so neither fixes the 190–200-face ceiling. They exist so we can
A/B the scheduling cost in isolation and as the baseline the new renderers must
beat. The demo app exposes both under **Motion → Renderer**.

## Roadmap

Sequenced cheapest-first. Each tier should be validated with the existing
profiling method (build the demo, run the 12 × 24 Replay, capture a Chrome
performance trace, compare against [performance-profile.md](performance-profile.md)) before
committing to the next.

### Tier 0 — `dom-fold`: 2.5D `scaleY` fold (cheapest experiment)

Stay in the DOM, but replace the true 3D `rotateX` with a `scaleY` fold:

- Drop `perspective`, `transform-style: preserve-3d`, and
  `backface-visibility: hidden`.
- Animate the leaf with `transform: scaleY()` from a top/bottom
  `transform-origin`, plus a darkening gradient overlay for depth.

This reads as a flip but removes the per-cell 3D rendering contexts that are the
compositor's most expensive input. The reverted "activate flip faces only while
animating" experiment proved that *toggling* 3D context per flip is costly; this
goes the other way and makes every cell permanently cheap to composite. **This
is the first thing to try** — CSS-only, and it may push the breakpoint well past
200 faces, possibly removing the need for a second renderer at realistic sizes.

Optional companions: reduce faces per cell 4 → 2 (pseudo-elements), and
`content-visibility: auto` on offscreen rows.

### Tier 1 — `canvas`: single 2D canvas per board (pragmatic win)

Render the board to one `<canvas>` instead of thousands of DOM nodes:

- One layer instead of hundreds; the compositor problem disappears by
  construction.
- **Glyph cache**: pre-render each alphabet char once to an offscreen canvas,
  then `drawImage`. Never call `fillText` in the animation loop.
- Fold via `ctx.setTransform` `scaleY` on the leaf + gradient overlay.
- **Dirty-cell redraw**: only repaint cells currently flipping; settled cells
  persist, so per-frame cost is `O(active cells)`.
- Trade-off: lose CSS theming (becomes JS params). No accessibility cost — cells
  are already decorative.

### Tier 2 — `webgl`: instanced GPU renderer (scales to many rows/columns)

This is the endgame for "more rows and columns":

- **Glyph atlas** texture for the alphabet, built once.
- **Instanced quads**: one quad geometry, one instanced draw call for the entire
  board. Per-instance attributes: cell position, flip progress, from-glyph UV,
  to-glyph UV.
- **Vertex shader does the fold** — real perspective per leaf, computed on the
  GPU where rotating thousands of quads is trivial. Cost becomes ~`O(1)` draw
  calls regardless of cell count.
- Keep bundle small with regl / OGL / PixiJS rather than three.js.
- Pair with **`OffscreenCanvas` + a Web Worker** so the render and timeline run
  off the main thread; React and the host page never jank.

### Tier 3 — frontier (note, not yet recommended)

- **WebGPU**: even better instancing; a compute shader could drive the per-cell
  timeline on-GPU. Worth it only once already on a GPU path, and needs a WebGL
  fallback.
- **CSS Houdini Animation Worklet**: compositor-thread animations, but spec
  stability and support have been shaky — do not build on it yet.

## `renderer` value map

All five renderers are shipped and selectable via the `renderer` prop. They
share one timeline core (`src/timeline.ts`: `tickPlan` / `planCellTimeline` /
`sampleCell`) so timing — including icon dwell, deceleration tail, and per-row
staggering — is identical across renderers.

| Value         | Status   | Technique |
| ------------- | -------- | --------- |
| `dom`         | shipped  | DOM/CSS `rotateX`, per-cell scheduling |
| `dom-batched` | shipped  | DOM/CSS `rotateX`, batched-frame scheduling |
| `dom-fold`    | shipped  | DOM/CSS faces with `perspective:none` so `rotateX` projects to a flat `scaleY` fold |
| `canvas`      | shipped  | single 2D canvas; per-character sprite cache; dirty-cell redraw (`O(active cells)`/frame) |
| `webgl`       | shipped  | single canvas; one glyph-atlas texture; whole board drawn as batched quads in one `drawArrays` per frame; CPU-computed fold transforms; falls back to `canvas` when WebGL is unavailable |

### Implementation notes

- **Shared scene** (`src/renderer/scene.ts`): theme resolver (reads the same
  `--rsf-*` CSS variables, font, and colors the DOM renderer uses, so theming is
  honored), board layout (cell rects, alignment, row gaps), the `paintCard`
  sprite painter (background, border, seam, glyph, or rasterized icon), and the
  `foldPieces` geometry shared by canvas and webgl so their flips match.
- **Icon overlay**: the React icon node is rendered into a hidden host, its SVG
  is serialized with the resolved color inlined (so `currentColor` resolves),
  rasterized to an `<img>`, and baked into each card sprite / atlas cell. Non-SVG
  icons are skipped by the imperative renderers.
- **Shared controller** (`src/renderer/useFlapDisplay.ts`): plans every cell,
  tracks previous settled values for replay, runs one rAF loop, honors
  `startWhenVisible`, and fires `onAnimationComplete`.
- **Accessibility** is unchanged: the wrapper keeps `role="img"` + `aria-label`;
  the canvas is `aria-hidden`.

### Known follow-ups (not yet done)

- The webgl fold transform is computed on the CPU per quad. Moving it into the
  vertex shader (true per-instance folding) and using instanced draws would push
  cost toward `O(1)` and add real perspective. The atlas + single-draw-call
  batching is already in place.
- `OffscreenCanvas` + Web Worker for canvas/webgl to move rendering off the main
  thread (Tier 2 stretch).
- A `dom-fold` two-face DOM (fewer faces per cell) for additional DOM headroom.

## Verification

- Unit tests (`tests/timeline.test.mjs`, `tests/scene.test.mjs`): tick planning,
  icon dwell, the `sampleCell` state machine, board layout/alignment, and the
  `foldPieces` geometry across the flip.
- Render tests (`tests/render.test.mjs`): every renderer through
  `react-dom/server` — DOM faces and cell counts, single-canvas output, the
  WebGL→canvas SSR fallback, icon acceptance, alignment, number formatting, and
  className passthrough.
- Browser pass: headless-Chrome screenshots confirmed all five renderers paint
  correct cards, glyphs, seams, theming, and layout, with WebGL using a real GL
  context (not the fallback).

## Recommendation (validated by profiling)

The renderers have now been profiled at 288, 800, and 1800 cells on a real GPU
(see [performance-profile.md](performance-profile.md), "Renderer Comparison"). The data overturns
the original Tier 0 hypothesis:

- **Use `canvas` or `webgl` for dense boards.** Both hold a locked 60 fps with
  zero dropped frames from 288 to 1800 cells, while the DOM renderers fall from
  59 → 18 → 2 fps. Board size becomes a non-issue.
- **Keep `dom` as the small-board default** (accessible, CSS-themeable, smooth at
  typical sizes; `dom-batched` is a marginal scripting win).
- **`dom-fold` is not recommended.** Profiling shows it is the *slowest* option at
  every size: dropping the per-cell 3D context removes the GPU layer promotion
  that makes the `rotateX` flip cheap, so the flat fold regresses to main-thread
  work. The Tier 0 premise — that the 3D context is the expensive input — is
  disproven; the 3D context is what *enables* cheap compositor-thread animation.
  `dom-fold` stays selectable as an instructive comparison, not a fast path.

Remaining headroom for the GPU paths: move the webgl fold into the vertex shader
(true instancing) and/or run canvas/webgl on an `OffscreenCanvas` worker. Neither
is needed for 60 fps at the sizes tested — they would bank headroom for extreme
boards.

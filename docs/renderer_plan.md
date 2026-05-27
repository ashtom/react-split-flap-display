# Renderer Plan

How the split-flap board is drawn and animated is now a first-class, pluggable
choice on the React component (`renderer` prop) rather than something the
library silently decides from board size. This document explains why, captures
the current renderers, and lays out the roadmap for renderers that scale to many
more rows and columns — including GPU paths.

## Why this exists

The 12 × 24 profile (`docs/performance-profile.md`) is the controlling evidence:
frames start dropping once roughly **190–200 flip faces animate at the same
time**, and the dominant cost is the browser **compositor** — `Composite/draw`,
`Layerize`, `UpdateDrawProperties`, and paint-artifact-compositor updates.
Scripting, style, and layout are comparatively small.

Every optimization shipped so far (shared rAF scheduler, removed forced reflow,
row staggering, batched dense timeline) attacks the *scripting* axis. That was
never the wall. The wall is the **layer model**: each `.rff-face` is a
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
performance trace, compare against `docs/performance-profile.md`) before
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

## `renderer` value map (target)

| Value         | Status   | Technique |
| ------------- | -------- | --------- |
| `dom`         | shipped  | DOM/CSS `rotateX`, per-cell scheduling |
| `dom-batched` | shipped  | DOM/CSS `rotateX`, batched-frame scheduling |
| `dom-fold`    | planned  | DOM/CSS `scaleY` 2.5D fold (Tier 0) |
| `canvas`      | planned  | single 2D canvas, dirty-cell redraw (Tier 1) |
| `webgl`       | planned  | instanced GPU quads + glyph atlas (Tier 2) |

## Recommendation

1. Implement Tier 0 (`dom-fold`) and re-profile the 12 × 24 Replay. If the face
   ceiling jumps substantially, this may be enough.
2. If real targets are larger, build the Tier 1 `canvas` renderer and profile.
   It is likely sufficient and far simpler than WebGL.
3. Go to Tier 2 (`webgl` / `OffscreenCanvas`) only for genuinely huge boards or
   to bank headroom.

Stop investing in scheduler/stagger/icon-path tuning — the profile shows that
axis is exhausted; the remaining wins are in the layer model.

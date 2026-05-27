# React Split-Flap

Configurable split-flap display components for React.

The package is a standalone extraction of a production split-flap animation pattern:

- one or more rows
- numeric displays with fixed digit counts
- text displays with fixed cell counts
- configurable alphabet
- configurable timing and deceleration
- optional icon slot inside a chosen row/cell
- CSS variables for sizing, color, borders, and physical flap styling
- a pluggable rendering backend (DOM, 2D canvas, or WebGL) that keeps large boards at 60fps

## Install

```sh
pnpm add react-split-flap
```

For local use before publishing:

```sh
pnpm add ../react-split-flap
```

Import the component and styles:

```tsx
import { SplitFlapDisplay } from "react-split-flap";
import "react-split-flap/styles.css";
```

## Number Display

```tsx
<SplitFlapDisplay
  value={1234}
  digitCount={4}
  timing={{ durationMs: 800 }}
/>
```

Values are clamped to the available digits. For `digitCount={4}`, numbers larger than `9999` render as `9999`.

## Multi-Row Text Display

```tsx
<SplitFlapDisplay
  textAlign="center"
  rows={[
    { value: "TURN PODCASTS", length: 17, rollEvenWhenSettled: true },
    { value: "INTO A SEARCHABLE", length: 17, rollEvenWhenSettled: true, startDelayMs: 33 },
    { value: "LIBRARY", length: 17, rollEvenWhenSettled: true, startDelayMs: 66 },
  ]}
  timing={{
    digitStaggerMs: 11,
    launchDelayMs: 1000,
  }}
/>
```

Use `textAlign="left"` or `textAlign="right"` to keep text flush to an edge, or set `textAlign` per row in a row config.

`rollEvenWhenSettled` makes cells that already match the target do a full alphabet rotation and land back on the same character. This is useful for padded spaces in headline rows.

## Icon Slot

```tsx
function Logo() {
  return <svg viewBox="0 0 32 32"><path d="..." /></svg>;
}

<SplitFlapDisplay
  value={1234}
  digitCount={4}
  icon={<Logo />}
  iconPlacement={{ cellIndex: 1, beforeChar: "0" }}
/>
```

For multi-row displays, add `rowIndex`:

```tsx
iconPlacement={{ rowIndex: 0, cellIndex: 8, beforeChar: "M" }}
```

`beforeChar` controls where the icon is inserted into the chosen cell's alphabet. For numeric displays, `"0"` makes the icon appear after the heart and before digits. For text rows that land on letters, place it before a letter that the roll will pass through.

## Timing

```tsx
<SplitFlapDisplay
  value={42}
  digitCount={4}
  timing={{
    tickMs: 24,
    decelerationTailMs: [60, 95, 145, 180],
    digitStaggerMs: 55,
    durationMs: 600,
    iconPauseMs: 1000,
    iconTickMultiplier: 10,
    launchDelayMs: 0,
    rowStaggerMs: 0,
  }}
/>
```

The component advances each cell through the alphabet one character at a time. The fast part uses `tickMs`; the final steps use `decelerationTailMs`. The CSS flip duration is matched to each step so the flap stays in motion during a roll.

## Styling

The default CSS uses `em` sizing, so the display scales with `font-size`.

```css
.my-wall {
  font-size: 4rem;
  --rsf-cell-width: 1.067em;
  --rsf-cell-height: 1.333em;
  --rsf-gap: 0.25em;
  --rsf-face-bg: #111;
  --rsf-face-color: #fff;
  --rsf-border: rgb(255 255 255 / 0.16);
  --rsf-seam: #050505;
  --rsf-bottom-edge: #050505;
}
```

## Renderers

Every renderer produces the same split-flap animation, the same public API, and
the same accessible output (`role="img"` with an `aria-label`; the flaps are
decorative). They differ only in how the board is drawn, which determines how it
scales as the number of cells grows. Pick one with the `renderer` prop:

```tsx
<SplitFlapDisplay rows={rows} renderer="canvas" />
```

| `renderer` | How it draws | Use it for |
| --- | --- | --- |
| `"dom"` *(default)* | One element per flap; the flip is a CSS 3D `rotateX`, GPU-composited. | Small/typical boards. Fully CSS-themeable, accessible, smooth at normal sizes. |
| `"canvas"` | The whole board on one 2D canvas; only changed cells repaint. | Large/dense boards. Flat 60fps regardless of cell count. |
| `"webgl"` | The whole board as batched quads from one glyph atlas, one draw call per frame. | The densest boards, or to bank headroom. Falls back to `canvas` if WebGL is unavailable. |
| `"dom-batched"` | Same as `"dom"`, but coalesces per-frame writes. | A marginal scripting win over `"dom"`; same scaling limits. |
| `"dom-fold"` | Same DOM faces with a flat `scaleY` fold instead of the 3D rotation. | Not recommended — see below. |

**Choosing for board size.** The DOM renderers animate one element per flap, so
cost scales with the number of cells; the canvas/WebGL renderers collapse the
board to a single layer, so cost is effectively flat. Measured on an Apple M4
(real GPU), replaying a fully-packed board:

| board | `dom` | `canvas` / `webgl` |
| --- | --- | --- |
| 288 cells (12×24) | ~59fps | **60fps** |
| 800 cells (20×40) | ~18fps | **60fps** |
| 1800 cells (30×60) | ~2fps | **60fps** |

So: keep the default `"dom"` for normal displays, and switch to `"canvas"` (or
`"webgl"`) once a board gets large enough to drop frames. The trade-off for the
canvas/WebGL paths is that flap styling comes from the resolved CSS variables at
render time rather than live CSS.

> `"dom-fold"` is kept for completeness but is **not** a performance option:
> dropping the 3D context removes the GPU layer promotion that makes the `"dom"`
> flip cheap, so it is the slowest renderer at every size. See
> [`docs/performance-profile.md`](docs/performance-profile.md) and
> [`docs/renderer_plan.md`](docs/renderer_plan.md) for the full comparison.

## Development

```sh
pnpm install
pnpm test
pnpm dev
```

The demo includes a four-digit number display, a 17-cell three-row headline
variant, and a renderer selector. It accepts `?renderer=`, `?rows=`, `?cols=`,
`?icon=0`, and `?fill=1` query parameters for sharing a configuration.

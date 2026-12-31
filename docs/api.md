# SplitFlapDisplay API

[Quick start](../README.md#quick-start) · [Props](#props) · [Line updates](#line-updates) · [Timing](#timing) · [Styling](#styling) · [Known issues](#known-issues-in-020)

Import `SplitFlapDisplay` from `@ashtom/react-split-flap-display` and load `@ashtom/react-split-flap-display/styles.css` once.

## Props

All props are optional. Row and cell indices are zero-based.

| Prop | Default | Behavior |
| --- | --- | --- |
| `value` | `""` | String or number for a single row. |
| `rows` | Uses `value` | A nonempty array of strings, numbers or row objects takes precedence. |
| `digitCount` | Inferred from value | Fixed cell count for numbers or text, including hidden columns. |
| `alphabet` | `DEFAULT_ALPHABET` | String or array of single characters in flip order. |
| `padChar` | Space | Text padding and starting glyph. Numeric formatting uses zero when this is a space. |
| `textAlign` | `"left"` | `"left"`, `"center"` or `"right"` within each row. |
| `verticalAlign` | `"top"` | `"top"`, `"center"` or `"bottom"` within the board. |
| `hiddenColumns`, `highlightColumns` | None | Arrays of column indices applied to every row unless overridden. |
| `renderer` | `"webgl"` | Select a [rendering backend](#renderers). |
| `animate` | `true` | Set to `false` to display the target immediately. |
| `animationKey` | `0` | Change this number or string to replay from padding. |
| `rollEvenWhenSettled` | `false` | Give matching cells a full rotation, including padding. |
| `startWhenVisible` | `true` | Observe visibility before the first animation. Set to `false` to start on mount. |
| `visibilityThreshold` | `0.35` | IntersectionObserver threshold from 0 to 1. An initial intersecting entry can start playback below this ratio. |
| `timing` | [Timing defaults](#timing) | Partial `SplitFlapTiming` object. |
| `onAnimationComplete` | None | Completion callback. Static updates can also trigger it. See [limitations](#known-issues-in-020). |
| `sound` | `false` | Enable synthesized [flap sounds](#sound). |
| `icon`, `iconPlacement` | None | Supply both to show an [icon](#icon-slot) during a roll. |
| `seamLines` | `2` | Use `1` for the seam alone or `2` for the seam and shadow. |
| `className`, `style` | None | Class and inline styles on the board wrapper. |
| `rowClassName` | None | Class on each row in DOM renderers. |
| `ariaLabel` | Formatted rows | Overrides the accessible name of the board, which has `role="img"`. Hidden columns become spaces in the generated label. |

### Row options

A `SplitFlapRowConfig` requires `value`. Each row can override `alphabet`, `digitCount`, `hiddenColumns`, `highlightColumns`, `padChar`, `rollEvenWhenSettled` and `textAlign`.

- `length` sets the text width. For numbers, `digitCount` takes precedence.
- `min` and `max` constrain numeric values supplied through props.
- `startDelayMs` adds a delay to that row, defaulting to zero.
- `className` adds a class to that DOM row.

### Alphabet

The default alphabet is `" ABCDEFGHIJKLMNOPQRSTUVWXYZ♥0123456789.:"`, including a leading space. The pad character comes first and duplicates are removed. Matching is case-sensitive. Use a custom alphabet for lowercase letters or punctuation.

```tsx
<SplitFlapDisplay value="Gate A-12" alphabet=" ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-" />
```

Animated rolls map missing characters to padding. Static rendering and the generated accessible label can retain the original input. Include every target character in your alphabet.

### Alignment

Text is cut off at the row width. Shorter text is padded according to `textAlign`. For vertical alignment, include blank rows in the board size.

```tsx
<SplitFlapDisplay
  digitCount={12}
  textAlign="center"
  verticalAlign="center"
  rows={["NOW BOARDING", "", ""]}
/>
```

This moves the message to the middle row. `"center"` and `"bottom"` redistribute outer rows made entirely of padding and preserve gaps inside the content. The default `"top"` keeps the supplied row order, including leading blanks.

## Line updates

[Example using a React ref](../README.md#updating-lines)

`setLine(line, value)` replaces one value. `setLines(updates)` commits all replacements in one render, preserving configured delays. Text is truncated to the existing width. Numbers use the width and padding but currently ignore row-specific `min` and `max`.

Overrides apply by displayed index after vertical alignment. They take precedence over subsequent prop changes until replaced or the component remounts. Changing `animationKey` replays the values and keeps the overrides. Use props alone if the parent should always control the displayed values.

## Timing

```tsx
<SplitFlapDisplay
  value={42}
  digitCount={4}
  timing={{
    tickMs: 24,
    decelerationTailMs: [60, 95, 145, 180],
    durationMs: 600,
    digitStaggerMs: 55,
    rowStaggerMs: 0,
    iconPauseMs: 1000,
    iconTickMultiplier: 10,
    launchDelayMs: 0,
  }}
/>
```

Times are in milliseconds. `iconTickMultiplier` scales the flip duration when the icon appears. Fast flips use `tickMs`. The last flips use the end of `decelerationTailMs`. For a moving cell, `durationMs` sets a minimum by extending its last flip. Longer rolls, staggering and icon pauses can extend total playback.

`launchDelayMs` applies to the first launch. Each column adds `digitStaggerMs` and each row adds `rowStaggerMs`. Omitting `rowStaggerMs` enables automatic staggering on boards with at least six rows and 144 cells. It rises from 48 ms at 144 cells to 180 ms at 216 cells and stays there. Set it to zero to disable that behavior.

## Icon slot

```tsx
<SplitFlapDisplay
  value={1234}
  digitCount={4}
  startWhenVisible={false}
  icon={<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="10" fill="currentColor" /></svg>}
  iconPlacement={{ rowIndex: 0, cellIndex: 1, beforeChar: "0" }}
/>
```

The icon appears only when the selected cell rolls through its position. `cellIndex` is required. `rowIndex` defaults to zero and `beforeChar` defaults to `"0"`. An absent anchor appends the icon to the alphabet. Use inline SVG for all renderers. Canvas and WebGL rasterize the first SVG in the icon.

## Sound

Prime the shared Web Audio context from a user gesture.

```tsx
import { useState } from "react";
import { SplitFlapDisplay, primeFlapSound } from "@ashtom/react-split-flap-display";

export function SoundBoard({ value }: { value: number }) {
  const [enabled, setEnabled] = useState(false);
  return (
    <>
      <button onClick={() => { primeFlapSound(); setEnabled(true); }}>Enable sound</button>
      <SplitFlapDisplay value={value} digitCount={4} sound={enabled} />
    </>
  );
}
```

Use `getFlapSoundParams()` to inspect the shared settings and `setFlapSoundParams(partial)` to adjust them across boards. Restore the defaults with `setFlapSoundParams(DEFAULT_FLAP_SOUND_PARAMS)`. The demo includes controls for the fields of `FlapSoundParams`.

## Renderers

| Renderer | Drawing method | When to use it |
| --- | --- | --- |
| `webgl` (default) | Textured quads drawn from a glyph atlas | Dense boards. Falls back to Canvas when WebGL is unavailable. |
| `canvas` | One 2D canvas with repainting of changed cells | Large boards using the 2D canvas API. |
| `dom` | Per-cell markup with CSS 3D flips | Live CSS changes, row classes or per-flap markup. |
| `dom-batched` | DOM faces with grouped tick writes | Batches DOM updates that fall in the same frame. |
| `dom-fold` | DOM faces with a flat vertical fold | A flat fold without perspective. |

**Migrating to 0.2.0.** The default changed from `dom` to `webgl`. Set `renderer="dom"` to preserve the previous server-rendered markup and per-flap styling hooks.

In a May 2026 headless Chrome benchmark on an Apple M4 with Metal acceleration, Canvas and WebGL averaged 60 fps on filled boards of 288, 800 and 1,800 cells. DOM averaged 59, 18 and 2 fps respectively. The test sampled six seconds after replay with icons off. The [archived profile](archive/performance-profile.md) includes frame times and methodology.

## Styling

Import your overrides after the package stylesheet and pass `className="my-board"` to the component.

```css
.rsf-display.my-board {
  font-size: 4rem;
  --rsf-cell-width: 1.067em;
  --rsf-cell-height: 1.333em;
  --rsf-gap: 0.25em;
  --rsf-row-gap: 0.18em;
  --rsf-face-bg: #111;
  --rsf-face-color: #fff;
  --rsf-highlight-color: #f5c518;
  --rsf-border: rgb(255 255 255 / 0.16);
  --rsf-seam: #050505;
  --rsf-bottom-edge: #050505;
}
```

- All renderers use the sizing and color settings above. Canvas and WebGL sample computed styles when measured. Use simple `px`, `em` or `rem` lengths and choose DOM for live CSS changes.
- The component sets `--rsf-seam-lines` inline. Use the `seamLines` prop to change it.
- DOM renderers support `--rsf-hidden-width`. Canvas and WebGL use 49% of the cell width for gaps.
- `--rsf-glyph-shift` provides the DOM first-paint fallback. The client replaces it with a measured inline value. Canvas and WebGL measure glyphs separately.

## Known issues in 0.2.0

- WebGL and Canvas can skip the first animation while waiting for visibility. Set `startWhenVisible={false}` to start on mount.
- Changing a line during playback can finish other rows early or replay cells with `rollEvenWhenSettled`.
- DOM completion callbacks can repeat or be missed. Avoid relying on exactly one callback per update.
- Moving hidden columns without changing board dimensions can leave Canvas and WebGL using the previous layout. Remount the display after changing the layout if needed.
- Some glyphs, including many emoji, occupy two UTF-16 code units and can split across cells during animation.

# React Split-Flap Display

A split-flap display for React, inspired by the mechanical departure boards at airports and train stations.

[Live demo](https://react-split-flap.vercel.app/) · [API reference](docs/api.md) · [Changelog](CHANGELOG.md)

## Install

Requires React and React DOM 18.2 or later.

```sh
pnpm add @ashtom/react-split-flap-display
```

## Quick start

```tsx
import { SplitFlapDisplay } from "@ashtom/react-split-flap-display";
import "@ashtom/react-split-flap-display/styles.css";

export function Counter() {
  return <SplitFlapDisplay value={42} digitCount={4} startWhenVisible={false} />;
}
```

The counter shows `0042`. Change `value` to flip to a new number. A four-digit counter clamps values to the range 0 through 9999.

`startWhenVisible={false}` starts the animation on mount. In 0.2.0, waiting for visibility can skip the first animation on WebGL and Canvas.

## Departure board

```tsx
<SplitFlapDisplay
  startWhenVisible={false}
  hiddenColumns={[5]}
  rows={[
    { value: "09:45 BERLIN  DELAYED", length: 21, highlightColumns: [14, 15, 16, 17, 18, 19, 20] },
    { value: "10:20 PARIS   ON TIME", length: 21, startDelayMs: 100 },
  ]}
/>
```

Columns start at zero. Column 5 turns the space after each time into a narrow gap. Columns 14 through 20 highlight `DELAYED` in yellow.

The default alphabet includes uppercase letters, digits, a space, `♥`, `.` and `:`. Pass a [custom alphabet](docs/api.md#alphabet) for lowercase letters or other symbols.

## Updating lines

For a live feed, use a ref to update one line or several at once.

```tsx
import { useRef } from "react";
import { SplitFlapDisplay, type SplitFlapDisplayHandle } from "@ashtom/react-split-flap-display";

export function Board() {
  const board = useRef<SplitFlapDisplayHandle>(null);
  return (
    <>
      <SplitFlapDisplay ref={board} digitCount={16} rows={["DEPARTURES", "", ""]} />
      <button onClick={() => board.current?.setLine(1, "GATE A12 ON TIME")}>
        Update gate
      </button>
      <button onClick={() => board.current?.setLines([
        { line: 1, value: "BERLIN  09:45" },
        { line: 2, value: "PARIS   10:20" },
      ])}>
        Update both flights
      </button>
    </>
  );
}
```

Each line keeps its width. Longer text gets cut off. Once you set a line through the ref, the ref value takes precedence over the value in `rows` until you remount the board. See [line updates](docs/api.md#line-updates) for details.

## Styling

Pass `className="board"` and load your CSS after the package stylesheet.

```css
.rsf-display.board {
  font-size: 3rem;
  --rsf-face-bg: #111;
  --rsf-face-color: #fff;
  --rsf-highlight-color: #f5c518;
}
```

Use `seamLines={1}` for a thinner gap between the flap halves. See [styling](docs/api.md#styling) for spacing, borders and sizing.

## Renderers

WebGL became the default in 0.2.0. It falls back to Canvas when WebGL is unavailable. Choose `renderer="canvas"` to use the 2D canvas directly, or `renderer="dom"` for per-cell markup and live CSS changes.

The [renderer guide](docs/api.md#renderers) covers all five options and the [known issues in 0.2.0](docs/api.md#known-issues-in-020).

## Sound

Set `sound` to hear the flaps as they turn. Call `primeFlapSound()` in a click handler so the browser can start audio. See the [sound example](docs/api.md#sound).

## Development

Use Node.js 24 and pnpm 10.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL printed by Vite. To try a dense board, append `?mode=text&renderer=canvas&rows=12&cols=24&icon=0&fill=1`.

- `pnpm typecheck` checks the library, demo and browser tests.
- `pnpm test` builds the library and runs the Node tests.
- `pnpm build:demo` builds the demo in `dist-demo/`.

The visual tests check glyph alignment in Chromium, Firefox and WebKit. Install ImageMagick with `identify` and `convert` on your PATH before running these commands.

```sh
pnpm exec playwright install chromium firefox webkit
pnpm test:visual
```

## License

[MIT](LICENSE)

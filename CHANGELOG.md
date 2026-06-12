# Changelog

## 0.2.0

### Breaking changes

- The default `renderer` changed from `"dom"` to `"webgl"`. The WebGL renderer
  produces the same animation, public API, and accessible output, but does not
  emit per-flap DOM markup. If you relied on the DOM renderer's markup or
  styling hooks (or its SSR markup shape), pass `renderer="dom"` explicitly to
  keep the previous behavior.

### Features

- Added `verticalAlign` (`"top" | "center" | "bottom"`) to position the content
  block on multi-row boards by redistributing surrounding blank rows, while
  preserving interior blank rows.

### Demo

- Redesigned the demo app: settings moved into a right-side sidebar, with
  config persistence, share links, and a copy-code action.

## 0.1.0

- Initial release.

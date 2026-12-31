# Changelog

## Unreleased

- Added an [API reference](docs/api.md), corrected the demo and repository links, and [archived the design notes](docs/archive/README.md).

## [0.2.0](https://github.com/ashtom/react-split-flap-display/releases/tag/v0.2.0) (2026-06-14, npm UTC)

First npm release under `@ashtom/react-split-flap-display`.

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

## 0.1.0 (2026-05-26, initial development version)

- Initial implementation.

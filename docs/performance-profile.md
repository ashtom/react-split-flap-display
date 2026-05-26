# Performance Profile: 12 x 24 Replay

Captured on the `optimize-large-display-animation` branch against the built demo preview on May 26, 2026.

## Scenario

- Text mode
- 12 rows
- 24 cells per row
- Replay animation
- Desktop viewport: 1280 x 1000

Trace files are stored outside the repo:

- `/tmp/react-flip-flap-profiles/normal-12x24.json`
- `/tmp/react-flip-flap-profiles/no-css-animation-12x24.json`
- `/tmp/react-flip-flap-profiles/no-icon-12x24.json`

## Results

| Variant | Long Tasks | Max Long Task | Style | Layout | Paint | Raster | Composite |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Normal | 72 | 37.7ms | 546.9ms | 175.2ms | 927.3ms | 966.3ms | 217.2ms |
| CSS animations disabled | 54 | 33.0ms | 106.0ms | 210.0ms | 1172.4ms | 1115.8ms | 287.4ms |
| Icon disabled | 11 | 20.8ms | 480.2ms | 157.1ms | 782.2ms | 716.7ms | 206.6ms |

## Interpretation

Disabling CSS animations does not materially improve the board. It reduces style recalculation but increases paint, raster, and compositing totals in this trace. That suggests CSS keyframe animation itself is not the main bottleneck.

Disabling the icon path has a much stronger effect. Long tasks drop from 72 to 11, max task time drops from 37.7ms to 20.8ms, and paint/raster work also falls. The icon path is therefore a disproportionately expensive part of the 12 x 24 replay.

The likely reason is not the SVG drawing alone. The icon placement injects an extra sentinel into one cell's alphabet, applies a high `iconTickMultiplier`, and adds `iconPauseMs`. That extends the active animation window and keeps parts of the board doing work for longer.

## Next Options

1. Profile the icon path more narrowly.
   - Compare icon enabled with `iconPauseMs: 0`.
   - Compare icon enabled with `iconTickMultiplier: 1`.
   - Compare icon enabled with a plain text sentinel instead of SVG.

2. Make icon animation cheaper without removing it.
   - Do not add the icon sentinel to the rolling alphabet for large boards.
   - Overlay the icon independently from the flap sequence.
   - Keep the cell's character roll normal and animate the icon as a separate absolutely positioned layer.

3. Batch scheduler writes by phase.
   - Keep this as a secondary option, because the profile points more strongly at icon-related extended activity than at CSS animation restarts.

## Recommendation

Do the narrow icon-path profile next. If confirmed, change the icon animation so it does not extend or multiply the flap tick sequence.

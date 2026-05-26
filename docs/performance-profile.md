# Performance Profile: 12 x 24 Replay

Captured on the `optimize-large-display-animation` branch against the built demo preview on May 26, 2026.

## Scenario

- Text mode
- 12 rows
- 24 cells per row
- 12 explicit text lines
- Replay animation
- Desktop viewport: 1440 x 1200

Trace files are stored outside the repo:

- `/tmp/react-flip-flap-targeted-profiles/targeted-icon-off-12x24.json`
- `/tmp/react-flip-flap-targeted-profiles/targeted-icon-on-same-text-12x24.json`
- `/tmp/react-flip-flap-targeted-profiles/targeted-icon-off-12x24-frames.json`
- `/tmp/react-flip-flap-targeted-profiles/targeted-icon-on-same-text-12x24-frames.json`

## Frame Buckets

The frame monitor sampled `requestAnimationFrame` cadence and counted faces with active flip animation classes.

| Active rows | Icon off max frame | Icon off >32ms frames | Icon off max active faces | Icon on max frame | Icon on >32ms frames | Icon on max active faces |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 16.8ms | 0 | 168 | 17.6ms | 0 | 170 |
| 5 | 32.6ms | 1 | 186 | 16.9ms | 0 | 188 |
| 6 | 33.7ms | 3 | 196 | 17.5ms | 0 | 196 |
| 7 | 50.0ms | 5 | 200 | 17.7ms | 0 | 200 |
| 8 | 33.2ms | 1 | 198 | 33.3ms | 1 | 200 |
| 9 | n/a | n/a | n/a | 33.3ms | 1 | 200 |

The worst icon-off frames after the first-row startup spike happen when 5 to 7 rows are active and roughly 186 to 196 faces are animating. That matches the visible stutter around the fifth and sixth rows becoming active.

The same-text icon-on run is not materially worse. It has fewer long frames in this sample, but the trace totals have the same shape and the same dominant browser work. That means the checkbox is not the primary performance lever for this board size.

## Trace Totals

These totals are inclusive Chrome trace durations, so they are useful for comparing shape rather than absolute wall-clock time.

| Variant | Long tasks | Max `RunTask` | Scripting | Style | Layout | Paint | Raster | Composite/draw |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Icon off | 4 | 76.0ms | 9018.3ms | 961.5ms | 231.1ms | 292.5ms | 628.7ms | 5691.6ms |
| Icon on, same text | 0 | 37.7ms | 8445.8ms | 918.9ms | 213.2ms | 268.7ms | 529.2ms | 4883.5ms |

Top trace entries in both runs are dominated by:

- `RunTask`
- `ProxyMain::BeginMainFrame`
- `WebFrameWidgetImpl::UpdateLifecycle`
- `MainFrame.Draw`
- `LayerTreeImpl::UpdateDrawProperties`
- `Layerize`
- paint artifact compositor updates

## Interpretation

The bottleneck is not the Marvin SVG by itself. The broad earlier profile made the icon path look decisive, but a controlled same-text run does not support that. Disabling Marvin removes its extra sentinel/timing path, but the board still starts missing frames when the number of active flip faces approaches roughly 190 to 200.

The expensive work is mostly browser rendering pipeline work: compositing, draw-property updates, layerization, paint artifact updates, and raster/draw tasks. Layout is present but much smaller. More scheduler tuning can reduce callback churn, but it will not remove the main cost of animating hundreds of 3D DOM faces at the same time.

## Next Options

1. Cap active faces more directly.
   - Increase large-board column staggering, not just row staggering.
   - This would reduce simultaneous faces without delaying whole rows as visibly as the rejected stronger row stagger.

2. Add a dense-board rendering path.
   - Keep the current DOM/CSS implementation for normal boards.
   - Render large boards through a canvas or sprite-based row layer where a row costs one or a few drawing surfaces instead of 96 DOM faces.

3. Reduce face count per cell.
   - Explore a two-face or pseudo-element implementation for large boards.
   - The goal is to preserve the visual split while giving the compositor fewer independent layers and transforms.

## Recommendation

Do not spend more time on the checkbox or icon path first. The next useful optimization should reduce simultaneous active faces or switch large boards away from hundreds of independently animated DOM faces.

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

- `/tmp/react-split-flap-targeted-profiles/targeted-icon-off-12x24.json`
- `/tmp/react-split-flap-targeted-profiles/targeted-icon-on-same-text-12x24.json`
- `/tmp/react-split-flap-targeted-profiles/targeted-icon-off-12x24-frames.json`
- `/tmp/react-split-flap-targeted-profiles/targeted-icon-on-same-text-12x24-frames.json`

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

---

# Renderer Comparison: 12×24 → 30×60 (2026-05-27)

Captured on `renderer-config-option` after the `dom-fold`, `canvas`, and `webgl`
renderers landed. Methodology: headless Chrome (`--headless=new`) on an **Apple
M4 (ANGLE Metal — real GPU, not SwiftShader)**, demo served from `dist-demo`. For
each renderer the harness loads a fully-packed board (`?fill=1`, icon off),
injects a `requestAnimationFrame` sampler, clicks **Replay**, and samples frame
deltas for 6 s. `drawFrames` counts how many frames the imperative renderers
actually painted (proves they animated). Reproduced across runs; numbers are
representative.

| cells | renderer | fps (mean) | p95 frame | max frame | frames >32ms | jank (ms) | drawFrames |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **288** (12×24) | dom | 59 | 17 | 67 | 4 | 133 | – |
| | dom-batched | 59 | 17 | 67 | 4 | 133 | – |
| | dom-fold | 38 | 83 | 233 | 57 | 2248 | – |
| | canvas | **60** | 18 | 18 | **0** | **0** | 215 |
| | webgl | **60** | 18 | 18 | **0** | **0** | 216 |
| **800** (20×40) | dom | 18 | 233 | 300 | 57 | 4064 | – |
| | dom-batched | 19 | 217 | 234 | 57 | 4064 | – |
| | dom-fold | 6 | 383 | 433 | 23 | 5066 | – |
| | canvas | **60** | 18 | 18 | **0** | **0** | 330 |
| | webgl | **60** | 18 | 18 | **0** | **0** | 331 |
| **1800** (30×60) | dom | 2 | 900 | 900 | 11 | 5400 | – |
| | dom-batched | 2 | 817 | 817 | 11 | 4750 | – |
| | dom-fold | 1.5 | 1067 | 1067 | 9 | 5750 | – |
| | canvas | **60** | 18 | 18 | **0** | **0** | 362 |
| | webgl | **60** | 18 | 18 | **0** | **0** | 362 |

## Findings

1. **The DOM renderers collapse as the board grows.** 59 fps at 288 cells, 18 fps
   at 800, 2 fps at 1800. This is exactly the "crappy as the display gets larger"
   behavior — and it shows up even on a fast GPU. `dom-batched` is marginally
   better than `dom` (less scripting churn) but follows the same curve, confirming
   scheduling was never the lever.

2. **`canvas` and `webgl` hold a locked 60 fps with zero dropped frames at every
   size**, 288 → 1800 cells. `drawFrames` (215→362) proves they painted every
   frame and then stopped when the animation settled (no idle work). Collapsing
   the board to a single layer / a single draw call removes the per-cell cost
   entirely — the scaling is effectively flat.

3. **`dom-fold` is the *worst* option, not a win.** The Tier 0 hypothesis (that
   the per-cell 3D context is the compositor's expensive input) is **disproven**.
   Removing `perspective` / `preserve-3d` / `backface-visibility:hidden` removes
   the very thing that lets Chrome promote each flipping face to a GPU layer and
   animate the transform on the compositor thread. The flat `scaleY` projection
   falls back to main-thread work and is ~2× slower than the 3D `rotateX` it was
   meant to replace.

## Recommendation (updated)

- For dense boards, use **`canvas`** (simplest, themeable-by-redraw, flat 60 fps)
  or **`webgl`** (one draw call/frame, most headroom). Both make board size a
  non-issue on this hardware.
- Keep **`dom`** as the default for small boards (accessible, CSS-themeable,
  smooth at typical sizes).
- **Do not use `dom-fold`** for performance — it regresses. It remains selectable
  and is instructive (it demonstrates that the 3D context is what enables cheap
  GPU compositing), but it is not a recommended path.

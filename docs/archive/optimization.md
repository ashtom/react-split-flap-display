# Large Display Animation Optimization

> **Archived snapshot from 2026-05-27.** This records the work and assumptions at that time. See the [current guide](../../README.md) for supported options and defaults.

## Problem

Large boards such as 12 rows by 24 columns can animate 288 cells at once. The current implementation schedules every cell tick independently and performs DOM writes for each tick. That creates many timer callbacks and bursts of style work during Replay, which can drop frames.

## Plan

1. Batch scheduled tick work with a shared `requestAnimationFrame` scheduler.
   - Replace per-tick `setTimeout` calls with cancellable tasks processed from one animation frame loop.
   - Keep row timing, digit staggering, icon pauses, and completion behavior unchanged.

2. Remove forced layout from flip restarts. Done.
   - `triggerFlap()` restarts the animation by toggling between two class variants (`rsf-cell-flipping-a` / `rsf-cell-flipping-b`) instead of forcing layout with `offsetWidth`.
   - The alternating classes act as distinct animation identifiers, so the keyframes replay without a synchronous reflow.

3. Spread large board work across row batches.
   - Add an automatic or configurable row stagger for large row counts.
   - Preserve the board-wide animation feel while reducing same-frame work.

4. Add a cheaper animation path for blank rows. Skipped for now.
   - Blank newline rows should animate, but they do not need a full alphabet rotation in every cell.
   - Use a short shuffle before settling to spaces when the row is entirely blank.

5. Reduce active DOM work per cell. Reverted.
   - Keep settled cells cheap and only promote active cells into full flip state while animating.
   - This made the animation worse because changing attributes, `display`, perspective, and 3D context during each flip caused extra style/layout/compositor work.
   - Keep the cell DOM and rendering model stable during animation.

6. Batch DOM writes in the scheduler by phase.
   - The scheduler currently runs due callbacks together, but each callback still writes text, style, and classes immediately.
   - Split each frame into text/style writes first, then class toggles, so the browser sees fewer interleaved invalidations.

7. Animate rows through one CSS custom property timeline.
   - Instead of updating every active cell on every tick, precompute per-cell character sequences and drive row progress from a small number of row-level updates.
   - This keeps large boards from doing hundreds of independent class changes in the same frame.

8. Replace half-face DOM flips with a sprite/canvas rendering path for large boards.
   - Keep the React API and normal DOM mode for small boards.
   - Use a single canvas layer per row or board for dense displays where DOM face count dominates.

9. Profile text and icon writes separately from CSS animation.
   - Use Chrome Performance traces to identify whether the dominant cost is scripting, style recalculation, paint, or compositing.
   - Pick the next implementation based on that evidence rather than adding more speculative CSS toggles.

10. Reduce simultaneous active faces.
   - The targeted profile shows frame drops when the board reaches roughly 190 to 200 active flip faces.
   - Prefer column staggering or a dense-board rendering path over more icon-path tuning.

## Status

- Fix 1 is implemented on `optimize-large-display-animation`.
- Fix 2 is implemented on `optimize-large-display-animation`.
- Fix 3 is implemented on `optimize-large-display-animation`.
- Fix 4 is skipped for now.
- Fix 5 was implemented, made performance worse, and was reverted.
- Step 9 is complete. See [performance-profile.md](performance-profile.md).
- Step 10 is the recommended next implementation target.

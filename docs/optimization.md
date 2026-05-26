# Large Display Animation Optimization

## Problem

Large boards such as 12 rows by 24 columns can animate 288 cells at once. The current implementation schedules every cell tick independently and performs DOM writes for each tick. That creates many timer callbacks and bursts of style work during Replay, which can drop frames.

## Plan

1. Batch scheduled tick work with a shared `requestAnimationFrame` scheduler.
   - Replace per-tick `setTimeout` calls with cancellable tasks processed from one animation frame loop.
   - Keep row timing, digit staggering, icon pauses, and completion behavior unchanged.

2. Remove forced layout from flip restarts.
   - `triggerFlip()` currently forces layout with `offsetWidth` before adding animation classes back.
   - Replace that with a restart strategy that separates class removal and class addition across frame phases or uses animation identifiers.

3. Spread large board work across row batches.
   - Add an automatic or configurable row stagger for large row counts.
   - Preserve the board-wide animation feel while reducing same-frame work.

4. Add a cheaper animation path for blank rows. Skipped for now.
   - Blank newline rows should animate, but they do not need a full alphabet rotation in every cell.
   - Use a short shuffle before settling to spaces when the row is entirely blank.

5. Reduce active DOM work per cell.
   - Keep settled cells cheap and only promote active cells into full flip state while animating.
   - This is a larger structural change and should come after scheduler and reflow fixes.

6. Add a large-board performance mode.
   - For high cell counts, automatically reduce redundant settled-cell rolls, increase row staggering, or shorten tick plans.
   - Gate this behind clear defaults so small displays keep their current behavior.

## Status

- Fix 1 is implemented on `optimize-large-display-animation`.
- Fix 2 is implemented on `optimize-large-display-animation`.
- Fix 3 is implemented on `optimize-large-display-animation`.
- Fix 4 is skipped for now.
- Fix 5 is implemented on `optimize-large-display-animation`.

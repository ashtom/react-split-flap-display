import { type RefObject, useEffect, useRef, useState } from "react";
import {
  type CellTimeline,
  type NormalizedRow,
  type SplitFlapTiming,
  planCellTimeline,
} from "../timeline";
import { playFlapClack } from "../sound";

export type BoardCell = {
  rowIndex: number;
  cellIndex: number;
  timeline: CellTimeline;
};

export type BoardFrame = {
  cells: BoardCell[];
  elapsedMs: number;
};

export type FlapDisplayOptions = {
  rows: NormalizedRow[];
  timing: SplitFlapTiming;
  animate: boolean;
  animationKey: string | number;
  getAlphabet: (rowIndex: number, cellIndex: number, row: NormalizedRow) => readonly string[];
  sound: boolean;
  startWhenVisible: boolean;
  visibilityThreshold: number;
  rootRef: RefObject<HTMLElement | null>;
  onComplete?: () => void;
};

function blanks(row: NormalizedRow): string {
  return "".padStart(row.digitCount, row.padChar);
}

/**
 * Shared animation controller for the imperative (canvas / webgl) renderers.
 *
 * It plans every cell's timeline (reusing the same `planCellTimeline` the DOM
 * batched scheduler uses, so timing is identical across renderers), tracks the
 * previous settled values for replay, runs a single `requestAnimationFrame`
 * loop, honors `startWhenVisible`, and fires `onComplete`. Each frame it calls
 * `draw(frame, fullRedraw)`; the backend decides how to paint. A returned
 * `redraw()` lets the backend repaint the current state after a resize.
 */
export function useFlapDisplay(
  options: FlapDisplayOptions,
  draw: (frame: BoardFrame, fullRedraw: boolean) => void,
): { redraw: (fullRedraw?: boolean) => void } {
  const {
    rows,
    timing,
    animate,
    animationKey,
    getAlphabet,
    sound,
    startWhenVisible,
    visibilityThreshold,
    rootRef,
    onComplete,
  } = options;

  const prevValuesRef = useRef<string[]>([]);
  const hasLaunchedRef = useRef(false);
  const previousKeyRef = useRef(animationKey);
  const cellsRef = useRef<BoardCell[]>([]);
  const elapsedRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  // Read live so toggling sound never restarts the animation effect.
  const soundRef = useRef(sound);
  soundRef.current = sound;

  const [visible, setVisible] = useState(!startWhenVisible);

  useEffect(() => {
    if (!startWhenVisible) {
      setVisible(true);
      return;
    }
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { threshold: visibilityThreshold });
    observer.observe(root);
    return () => observer.disconnect();
  }, [startWhenVisible, visibilityThreshold, rootRef]);

  useEffect(() => {
    const stop = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
    stop();

    const finalValues = rows.map((row) => row.value);
    const keyChanged = animationKey !== previousKeyRef.current;
    previousKeyRef.current = animationKey;

    const prevSource = !animate
      ? finalValues
      : keyChanged
        ? rows.map(blanks)
        : rows.map((row, index) => prevValuesRef.current[index] ?? blanks(row));

    const launchDelay = hasLaunchedRef.current ? 0 : timing.launchDelayMs;

    const cells: BoardCell[] = [];
    let completion = 0;
    rows.forEach((row, rowIndex) => {
      const prev = prevSource[rowIndex] ?? "";
      const target = finalValues[rowIndex] ?? "";
      const hidden = (row.hiddenColumns ?? []).length ? new Set(row.hiddenColumns) : null;
      for (let cellIndex = 0; cellIndex < row.digitCount; cellIndex++) {
        if (hidden?.has(cellIndex)) continue;
        const prevChar = prev[cellIndex] ?? row.padChar;
        const targetChar = target[cellIndex] ?? row.padChar;
        const startDelay = launchDelay
          + row.startDelayMs
          + (rowIndex * timing.rowStaggerMs)
          + (cellIndex * timing.digitStaggerMs);
        const timeline: CellTimeline = animate
          ? planCellTimeline({
            alphabet: getAlphabet(rowIndex, cellIndex, row),
            forceFullRotation: row.rollEvenWhenSettled,
            padChar: row.padChar,
            prevChar,
            startDelay,
            targetChar,
            timing,
          })
          : { initialChar: targetChar, finalChar: targetChar, ticks: [], settleMs: 0, completionMs: 0 };
        cells.push({ rowIndex, cellIndex, timeline });
        completion = Math.max(completion, timeline.completionMs);
      }
    });

    cellsRef.current = cells;
    prevValuesRef.current = finalValues;

    // Every flap flip across the board (time + column for stereo pan), sorted,
    // so the rAF loop can voice each as it comes due. The engine caps density.
    const flapEvents: Array<{ t: number; col: number; cols: number }> = [];
    for (const cell of cells) {
      const cols = rows[cell.rowIndex]?.digitCount ?? 0;
      for (const tk of cell.timeline.ticks) flapEvents.push({ t: tk.dueMs, col: cell.cellIndex, cols });
    }
    flapEvents.sort((a, b) => a.t - b.t);
    let soundCursor = 0;

    if (!animate || completion <= 0) {
      elapsedRef.current = completion;
      drawRef.current({ cells, elapsedMs: completion }, true);
      onCompleteRef.current?.();
      return stop;
    }

    if (!visible) {
      elapsedRef.current = 0;
      drawRef.current({ cells, elapsedMs: 0 }, true);
      return stop;
    }

    hasLaunchedRef.current = true;
    const start = performance.now();
    drawRef.current({ cells, elapsedMs: 0 }, true);

    const tick = (now: number) => {
      const elapsed = now - start;
      elapsedRef.current = Math.min(elapsed, completion);
      // Voice each flip that came due this frame (capped per frame; the engine
      // also slot-caps), so the riffle thickens with the cascade and pans by
      // column.
      let emitted = 0;
      while (soundCursor < flapEvents.length && flapEvents[soundCursor]!.t <= elapsed) {
        if (soundRef.current && emitted < 12) {
          const ev = flapEvents[soundCursor]!;
          playFlapClack({ column: ev.col, columns: ev.cols });
          emitted++;
        }
        soundCursor++;
      }
      if (elapsed >= completion) {
        rafRef.current = null;
        drawRef.current({ cells, elapsedMs: completion }, false);
        onCompleteRef.current?.();
        return;
      }
      drawRef.current({ cells, elapsedMs: elapsed }, false);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return stop;
  }, [rows, timing, animate, animationKey, getAlphabet, visible, rootRef]);

  const redrawRef = useRef((fullRedraw = true) => {
    drawRef.current({ cells: cellsRef.current, elapsedMs: elapsedRef.current }, fullRedraw);
  });

  return { redraw: redrawRef.current };
}

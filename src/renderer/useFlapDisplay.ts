import { type RefObject, useEffect, useRef, useState } from "react";
import {
  type CellTimeline,
  type NormalizedRow,
  type SplitFlapTiming,
  planCellTimeline,
} from "../timeline";
import { splitCharacters } from "../utils";
import { playFlapClack } from "../sound";

export type BoardCell = {
  rowIndex: number;
  cellIndex: number;
  timeline: CellTimeline;
  startedAt: number;
};

export type BoardFrame = {
  cells: BoardCell[];
  now: number;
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

type RowPlayback = {
  row: NormalizedRow;
  cells: BoardCell[];
};

/**
 * Shared animation controller for the imperative (canvas / webgl) renderers.
 *
 * Unchanged rows retain their timelines and start times. The board shares
 * a single animation frame and audio queue across overlapping row updates.
 * Backends can repaint the current frame after resizing with `redraw()`.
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

  const playback = useRef<{
    rows: RowPlayback[];
    animationKey: string | number;
    animate: boolean;
    lastFrame: number;
  } | null>(null);
  const frame = useRef<BoardFrame>({ cells: [], now: 0 });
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
    const waiting = animate && !visible;
    const previous = playback.current;
    const replay = previous?.animationKey !== animationKey;
    const start = performance.now();
    const launchDelay = previous ? 0 : timing.launchDelayMs;
    const next = rows.map((row, rowIndex): RowPlayback => {
      const old = previous?.rows[rowIndex];
      if (!replay && previous?.animate === animate && old?.row === row) return old;

      const prev = splitCharacters(replay ? "" : old?.row.value ?? "");
      const target = splitCharacters(row.value);
      const cells: BoardCell[] = [];
      const hidden = new Set(row.hiddenColumns);
      for (let cellIndex = 0; cellIndex < row.digitCount; cellIndex++) {
        if (hidden.has(cellIndex)) continue;
        const prevChar = prev[cellIndex] ?? row.padChar;
        const targetChar = target[cellIndex] ?? row.padChar;
        const startDelay = launchDelay
          + row.startDelayMs
          + (rowIndex * timing.rowStaggerMs)
          + (cellIndex * timing.digitStaggerMs);
        const still = waiting ? prevChar : targetChar;
        const timeline: CellTimeline = animate && !waiting
          ? planCellTimeline({
            alphabet: getAlphabet(rowIndex, cellIndex, row),
            forceFullRotation: row.rollEvenWhenSettled,
            padChar: row.padChar,
            prevChar,
            startDelay,
            targetChar,
            timing,
          })
          : { initialChar: still, finalChar: still, ticks: [], settleMs: 0, completionMs: 0 };
        cells.push({ rowIndex, cellIndex, timeline, startedAt: start });
      }
      return { row, cells };
    });

    const cells = next.flatMap((line) => line.cells);
    const paint = (now: number, full: boolean) => {
      frame.current = { cells, now };
      drawRef.current(frame.current, full);
    };
    // A preview must not consume the initial roll or its launch delay.
    if (waiting) {
      paint(start, true);
      return;
    }

    const run = { rows: next, animationKey, animate, lastFrame: previous?.lastFrame ?? -Infinity };
    playback.current = run;
    let completion = start;
    const flapEvents: Array<{ t: number; col: number; cols: number }> = [];
    for (const cell of cells) {
      const end = cell.startedAt + cell.timeline.completionMs;
      if (end <= start) continue;
      completion = Math.max(completion, end);
      const cols = rows[cell.rowIndex]!.digitCount;
      for (const tk of cell.timeline.ticks) {
        const t = cell.startedAt + tk.dueMs;
        if (t > run.lastFrame) flapEvents.push({ t, col: cell.cellIndex, cols });
      }
    }
    paint(start, true);
    if (completion === start) {
      onCompleteRef.current?.();
      return;
    }

    flapEvents.sort((a, b) => a.t - b.t);
    let soundCursor = 0;
    let raf: number;
    const tick = (now: number) => {
      run.lastFrame = now;
      // Voice each flip that came due this frame (capped per frame; the engine
      // also slot-caps), so the riffle thickens with the cascade and pans by
      // column.
      let emitted = 0;
      while (soundCursor < flapEvents.length && flapEvents[soundCursor]!.t <= now) {
        if (soundRef.current && emitted < 12) {
          const ev = flapEvents[soundCursor]!;
          playFlapClack({ column: ev.col, columns: ev.cols });
          emitted++;
        }
        soundCursor++;
      }
      paint(now, false);
      if (now >= completion) {
        onCompleteRef.current?.();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [rows, timing, animate, animationKey, getAlphabet, visible, rootRef]);

  const redrawRef = useRef((fullRedraw = true) => {
    drawRef.current(frame.current, fullRedraw);
  });

  return { redraw: redrawRef.current };
}

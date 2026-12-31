import {
  type CSSProperties,
  type ForwardedRef,
  type ReactNode,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type AlphabetInput,
  DEFAULT_ALPHABET,
  DEFAULT_PAD_CHAR,
  ICON_SENTINEL,
  type SplitFlapTextAlign,
  type SplitFlapVerticalAlign,
  alphabetWithIcon,
  charIndex,
  fitSplitFlapText,
  formatSplitFlapNumber,
  normalizeAlphabet,
  splitCharacters,
} from "./utils";
import {
  type NormalizedRow,
  type SplitFlapTiming,
  normalizeTiming,
  planCellTimeline,
  tickPlan,
} from "./timeline";
import { CanvasSplitFlap } from "./CanvasSplitFlap";
import { WebglSplitFlap } from "./WebglSplitFlap";
import { domGlyphShiftEm } from "./renderer/centering";
import { playFlapClack } from "./sound";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export type { SplitFlapTiming } from "./timeline";

/**
 * Selects how a board is rendered and animated.
 *
 * - `dom`: DOM/CSS faces with a 3D `rotateX` flip; each cell tick is scheduled
 *   independently. The original path.
 * - `dom-batched`: same DOM/CSS faces, but every tick due in the same frame is
 *   grouped into one batched write. Cheaper scripting churn on dense boards.
 * - `dom-fold`: same DOM/CSS faces with a flat (orthographic) `scaleY` fold
 *   instead of a 3D rotation. Dropping the per-cell 3D context also drops the
 *   GPU layer promotion that makes the `dom` flip cheap, which made it the slowest
 *   path in the May 2026 benchmark.
 * - `canvas`: a single 2D canvas per board — one layer instead of hundreds of
 *   independently animated faces.
 * - `webgl`: a GPU renderer that draws the whole board as textured quads.
 *
 * See the README renderer guide. WebGL is the default and falls back to Canvas.
 */
export type SplitFlapRenderer = "dom" | "dom-batched" | "dom-fold" | "canvas" | "webgl";

export type SplitFlapIconPlacement = {
  rowIndex?: number;
  cellIndex: number;
  beforeChar?: string;
};

export type SplitFlapRowConfig = {
  value: string | number;
  alphabet?: AlphabetInput;
  className?: string;
  digitCount?: number;
  /**
   * Column indices (0-based) that render as empty space instead of a flap card.
   * A hidden column still consumes a character of the row's value: with
   * `value="ABCDE"` and `hiddenColumns={[2]}`, only "AB" and "DE" are shown.
   * The row `length`/`digitCount` must include the hidden columns.
   */
  hiddenColumns?: number[];
  /**
   * Column indices (0-based) whose glyph is recolored — yellow by default — to
   * flag something like a delayed flight. Only the text color changes (the face
   * background is left as-is); themeable via the `--rsf-highlight-color` CSS
   * variable.
   */
  highlightColumns?: number[];
  length?: number;
  max?: number;
  min?: number;
  padChar?: string;
  rollEvenWhenSettled?: boolean;
  startDelayMs?: number;
  textAlign?: SplitFlapTextAlign;
};

export type SplitFlapDisplayProps = {
  value?: string | number;
  rows?: Array<string | number | SplitFlapRowConfig>;
  alphabet?: AlphabetInput;
  animate?: boolean;
  animationKey?: string | number;
  ariaLabel?: string;
  className?: string;
  digitCount?: number;
  /** Default hidden column indices applied to every row (see `SplitFlapRowConfig.hiddenColumns`). */
  hiddenColumns?: number[];
  /** Default highlight column indices applied to every row (see `SplitFlapRowConfig.highlightColumns`). */
  highlightColumns?: number[];
  icon?: ReactNode;
  iconPlacement?: SplitFlapIconPlacement | null;
  onAnimationComplete?: () => void;
  padChar?: string;
  renderer?: SplitFlapRenderer;
  rollEvenWhenSettled?: boolean;
  rowClassName?: string;
  /**
   * Height of the center gap between the two flap halves, in lines. `2` (default)
   * draws the seam plus a shadow line above it; `1` draws just the seam for a
   * thinner gap. Applies to every renderer. Sets `--rsf-seam-lines` inline.
   */
  seamLines?: 1 | 2;
  /** Play a synthesized split-flap clack while cells are flipping. Defaults to `false`. */
  sound?: boolean;
  startWhenVisible?: boolean;
  style?: CSSProperties;
  textAlign?: SplitFlapTextAlign;
  timing?: Partial<SplitFlapTiming>;
  /**
   * Vertical placement of the text block when the board has more rows than the
   * text fills. `"top"` (default) keeps the current behavior; `"center"` and
   * `"bottom"` push the blank rows above/around the content. A "blank" row is
   * one whose value is entirely padding; interior blank rows between content
   * stay put — only the rows surrounding the content block are redistributed.
   */
  verticalAlign?: SplitFlapVerticalAlign;
  visibilityThreshold?: number;
};

/**
 * One row update for the imperative API: which line (row index) to change and
 * the value to roll it to. The value is fitted to the line's fixed width — it
 * is truncated (cut off, never wrapped) rather than widening the line.
 */
export type SplitFlapLineUpdate = {
  line: number;
  value: string | number;
};

/**
 * Imperative handle exposed via a ref on `SplitFlapDisplay`. Use it to drive
 * individual lines without re-rendering the whole board from props.
 *
 * - `setLine` rolls a single line without restarting other rows.
 * - `setLines` applies several line updates as one atomic batch with the configured
 *   row and cell delays.
 *
 * Imperatively-set values take precedence over the matching `rows`/`value` prop
 * for that line until they are changed again.
 */
export type SplitFlapDisplayHandle = {
  setLine: (line: number, value: string | number) => void;
  setLines: (updates: SplitFlapLineUpdate[]) => void;
};

type CellRefs = {
  flapVariant: boolean;
  topText: HTMLSpanElement | null;
  bottomText: HTMLSpanElement | null;
  nextFullText: HTMLSpanElement | null;
  nextHalfText: HTMLSpanElement | null;
  topFace: HTMLSpanElement | null;
  bottomFace: HTMLSpanElement | null;
  nextFullFace: HTMLSpanElement | null;
  nextHalfFace: HTMLSpanElement | null;
};

type PlannedCellTick = {
  animationMs: number;
  column: number;
  dueMs: number;
  fromChar: string;
  refs: CellRefs;
  toChar: string;
};

type PlannedCellSettle = {
  char: string;
  dueMs: number;
  refs: CellRefs;
};

type AnimationTask = {
  callback: () => void;
  canceled: boolean;
  runAt: number;
};

const AUTO_ROW_STAGGER_CELL_THRESHOLD = 144;
const AUTO_ROW_STAGGER_MAX_CELL_THRESHOLD = 216;
const AUTO_ROW_STAGGER_MIN_ROWS = 6;
const AUTO_ROW_STAGGER_MIN_MS = 48;
const AUTO_ROW_STAGGER_MAX_MS = 180;

function automaticRowStaggerMs(rows: NormalizedRow[]) {
  const cellCount = rows.reduce((sum, row) => sum + row.digitCount, 0);
  if (rows.length < AUTO_ROW_STAGGER_MIN_ROWS || cellCount < AUTO_ROW_STAGGER_CELL_THRESHOLD) {
    return 0;
  }

  const pressure = Math.min(
    1,
    (cellCount - AUTO_ROW_STAGGER_CELL_THRESHOLD)
    / (AUTO_ROW_STAGGER_MAX_CELL_THRESHOLD - AUTO_ROW_STAGGER_CELL_THRESHOLD),
  );
  return Math.round(
    AUTO_ROW_STAGGER_MIN_MS
    + ((AUTO_ROW_STAGGER_MAX_MS - AUTO_ROW_STAGGER_MIN_MS) * pressure),
  );
}

let animationFrameId: number | null = null;
let animationTasks: AnimationTask[] = [];

function flushAnimationTasks(now: number) {
  animationFrameId = null;
  if (animationTasks.length === 0) return;

  const remainingTasks: AnimationTask[] = [];
  for (const task of animationTasks) {
    if (task.canceled) continue;
    if (task.runAt <= now) {
      task.callback();
    } else {
      remainingTasks.push(task);
    }
  }

  animationTasks = remainingTasks;
  if (animationTasks.length > 0) {
    animationFrameId = window.requestAnimationFrame(flushAnimationTasks);
  }
}

function scheduleAnimationTask(delayMs: number, callback: () => void) {
  const task: AnimationTask = {
    callback,
    canceled: false,
    runAt: performance.now() + delayMs,
  };

  animationTasks.push(task);
  if (animationFrameId === null) {
    animationFrameId = window.requestAnimationFrame(flushAnimationTasks);
  }

  return () => {
    task.canceled = true;
  };
}

function rowConfigFrom(value: string | number | SplitFlapRowConfig): SplitFlapRowConfig {
  if (typeof value === "object" && value !== null && "value" in value) {
    return value;
  }
  return { value };
}

/** Sorts, dedupes, and drops out-of-range column indices for a row. */
function normalizeColumnIndices(input: number[] | undefined, digitCount: number): number[] {
  if (!input || input.length === 0) return [];
  const seen = new Set<number>();
  const result: number[] = [];
  for (const raw of input) {
    const index = Math.trunc(raw);
    if (index < 0 || index >= digitCount || seen.has(index)) continue;
    seen.add(index);
    result.push(index);
  }
  return result.sort((a, b) => a - b);
}

/**
 * Accessible text for a row. Hidden columns are rendered as visual gaps, so the
 * character they consume is reported as a space rather than read aloud.
 */
function labelForRow(row: NormalizedRow): string {
  if (row.hiddenColumns.length === 0) return row.value;
  const hidden = new Set(row.hiddenColumns);
  return splitCharacters(row.value).map((char, index) => (hidden.has(index) ? " " : char)).join("");
}

/** A row that renders as nothing but padding — the candidates to move around. */
function isBlankRow(row: NormalizedRow): boolean {
  for (const char of splitCharacters(row.value)) {
    if (char !== row.padChar) return false;
  }
  return true;
}

/**
 * Reposition the content block (first to last non-blank row) within the board,
 * redistributing the surrounding blank rows. Interior blank rows are left in
 * place so deliberate gaps survive; only the leading/trailing blanks move.
 */
function applyVerticalAlign(rows: NormalizedRow[], verticalAlign: SplitFlapVerticalAlign): NormalizedRow[] {
  if (verticalAlign === "top" || rows.length === 0) return rows;

  let first = 0;
  while (first < rows.length && isBlankRow(rows[first]!)) first += 1;
  if (first === rows.length) return rows; // entirely blank — nothing to align

  let last = rows.length - 1;
  while (last >= 0 && isBlankRow(rows[last]!)) last -= 1;

  const block = rows.slice(first, last + 1);
  const outerBlanks = [...rows.slice(0, first), ...rows.slice(last + 1)];
  if (outerBlanks.length === 0) return rows;

  const topCount = verticalAlign === "bottom"
    ? outerBlanks.length
    : Math.floor(outerBlanks.length / 2);
  return [...outerBlanks.slice(0, topCount), ...block, ...outerBlanks.slice(topCount)];
}

function normalizeRows({
  alphabet,
  digitCount,
  hiddenColumns,
  highlightColumns,
  padChar,
  rollEvenWhenSettled,
  rows,
  textAlign,
  value,
  verticalAlign,
}: Pick<SplitFlapDisplayProps, "alphabet" | "digitCount" | "hiddenColumns" | "highlightColumns" | "padChar" | "rollEvenWhenSettled" | "rows" | "textAlign" | "value" | "verticalAlign">): NormalizedRow[] {
  const sourceRows = rows && rows.length > 0 ? rows : [value ?? ""];
  const defaultPad = padChar ?? DEFAULT_PAD_CHAR;
  const defaultAlphabet = normalizeAlphabet(alphabet ?? DEFAULT_ALPHABET, defaultPad);

  const normalized = sourceRows.map((source) => {
    const config = rowConfigFrom(source);
    const rowPad = config.padChar ?? defaultPad;
    const rowAlphabet = normalizeAlphabet(config.alphabet ?? defaultAlphabet, rowPad);
    const rowDigitCount = config.digitCount ?? digitCount;
    const rowLength = config.length ?? rowDigitCount ?? splitCharacters(String(config.value)).length;
    const rowTextAlign = config.textAlign ?? textAlign;
    const formatted = typeof config.value === "number"
      ? formatSplitFlapNumber(config.value, rowDigitCount ?? rowLength, {
        max: config.max,
        min: config.min,
        padChar: rowPad === DEFAULT_PAD_CHAR ? "0" : rowPad,
      })
      : fitSplitFlapText(String(config.value), rowLength, rowPad, rowTextAlign);
    const rowDigits = splitCharacters(formatted).length;

    return {
      alphabet: rowAlphabet,
      className: config.className,
      digitCount: rowDigits,
      min: config.min,
      max: config.max,
      hiddenColumns: normalizeColumnIndices(config.hiddenColumns ?? hiddenColumns, rowDigits),
      highlightColumns: normalizeColumnIndices(config.highlightColumns ?? highlightColumns, rowDigits),
      padChar: rowPad,
      rollEvenWhenSettled: config.rollEvenWhenSettled ?? rollEvenWhenSettled ?? false,
      startDelayMs: config.startDelayMs ?? 0,
      textAlign: rowTextAlign,
      value: formatted,
    };
  });

  return applyVerticalAlign(normalized, verticalAlign ?? "top");
}

function getCellRefs(cells: CellRefs[], index: number): CellRefs {
  let entry = cells[index];
  if (!entry) {
    entry = {
      flapVariant: false,
      topText: null,
      bottomText: null,
      nextFullText: null,
      nextHalfText: null,
      topFace: null,
      bottomFace: null,
      nextFullFace: null,
      nextHalfFace: null,
    };
    cells[index] = entry;
  }
  return entry;
}

function writeFaceText(textNode: HTMLSpanElement | null, faceNode: HTMLSpanElement | null, char: string) {
  const isIcon = char === ICON_SENTINEL;
  if (textNode) textNode.textContent = isIcon ? "" : char;
  if (!faceNode) return;
  if (isIcon) {
    faceNode.setAttribute("data-rsf-icon", "true");
  } else {
    faceNode.removeAttribute("data-rsf-icon");
  }
}

function writeFaces(refs: CellRefs, fromChar: string, toChar: string) {
  writeFaceText(refs.topText, refs.topFace, fromChar);
  writeFaceText(refs.bottomText, refs.bottomFace, fromChar);
  writeFaceText(refs.nextFullText, refs.nextFullFace, toChar);
  writeFaceText(refs.nextHalfText, refs.nextHalfFace, toChar);
}

function triggerFlap(refs: CellRefs, animationMs: number) {
  const { bottomFace, nextHalfFace } = refs;
  if (!bottomFace || !nextHalfFace) return;
  const duration = `${animationMs}ms`;
  const currentClass = refs.flapVariant ? "rsf-cell-flipping-b" : "rsf-cell-flipping-a";
  const previousClass = refs.flapVariant ? "rsf-cell-flipping-a" : "rsf-cell-flipping-b";
  refs.flapVariant = !refs.flapVariant;

  bottomFace.style.setProperty("--rsf-flip-duration", duration);
  nextHalfFace.style.setProperty("--rsf-flip-duration", duration);
  bottomFace.classList.remove(previousClass);
  nextHalfFace.classList.remove(previousClass);
  bottomFace.classList.add(currentClass);
  nextHalfFace.classList.add(currentClass);
}

function settleCell(refs: CellRefs, char: string) {
  writeFaces(refs, char, char);
  refs.bottomFace?.classList.remove("rsf-cell-flipping-a", "rsf-cell-flipping-b");
  refs.nextHalfFace?.classList.remove("rsf-cell-flipping-a", "rsf-cell-flipping-b");
}

function SplitFlapRow({
  animate,
  animationKey,
  denseRowTimeline,
  icon,
  iconBeforeChar,
  iconCellIndex,
  onComplete,
  row,
  rowClassName,
  rowIndex,
  sound,
  startWhenVisible,
  timing,
  visibilityThreshold,
}: {
  animate: boolean;
  animationKey: string | number;
  denseRowTimeline: boolean;
  icon?: ReactNode;
  iconBeforeChar?: string;
  iconCellIndex?: number | null;
  onComplete: (rowIndex: number) => void;
  row: NormalizedRow;
  rowClassName?: string;
  rowIndex: number;
  sound: boolean;
  startWhenVisible: boolean;
  timing: SplitFlapTiming;
  visibilityThreshold: number;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cellsRef = useRef<CellRefs[]>([]);
  const settledValueRef = useRef<string>(row.padChar.repeat(row.digitCount));
  const animationRunRef = useRef(0);
  const previousAnimationKeyRef = useRef(animationKey);
  const hasLaunchedRef = useRef(false);
  // Timing changes apply to the next roll. Inline timing props must not
  // cancel a running line when its parent updates a different one.
  const timingRef = useRef(timing);
  useIsomorphicLayoutEffect(() => { timingRef.current = timing; }, [timing]);
  const [visible, setVisible] = useState(!startWhenVisible);
  const finalValue = row.value;
  const cellAt = useCallback((index: number) => getCellRefs(cellsRef.current, index), []);
  const hasIcon = Boolean(icon);
  const alphabetFor = useCallback(
    (digitIndex: number) => {
      if (hasIcon && digitIndex === iconCellIndex) {
        return alphabetWithIcon(row.alphabet, iconBeforeChar ?? "0");
      }
      return row.alphabet;
    },
    [hasIcon, iconBeforeChar, iconCellIndex, row.alphabet],
  );

  useIsomorphicLayoutEffect(() => {
    const initial = animate ? settledValueRef.current : finalValue;
    const chars = splitCharacters(initial);
    for (let i = 0; i < row.digitCount; i++) {
      const refs = cellAt(i);
      settleCell(refs, chars[i] ?? row.padChar);
    }
  }, [animate, cellAt, finalValue, row.digitCount, row.padChar]);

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
  }, [startWhenVisible, visibilityThreshold]);

  useEffect(() => {
    const runId = animationRunRef.current + 1;
    animationRunRef.current = runId;

    const finish = () => {
      if (animationRunRef.current !== runId) return;
      settledValueRef.current = finalValue;
      hasLaunchedRef.current = true;
      onComplete(rowIndex);
    };

    const timing = timingRef.current;
    const animationKeyChanged = animationKey !== previousAnimationKeyRef.current;
    previousAnimationKeyRef.current = animationKey;

    if (animationKeyChanged) {
      const blanks = row.padChar.repeat(row.digitCount);
      settledValueRef.current = blanks;
      for (let i = 0; i < row.digitCount; i++) {
        const refs = cellAt(i);
        settleCell(refs, row.padChar);
      }
    }

    if (!animate) {
      splitCharacters(finalValue).forEach((char, index) => settleCell(cellAt(index), char));
      finish();
      return;
    }

    if (settledValueRef.current === finalValue && !row.rollEvenWhenSettled) {
      splitCharacters(finalValue).forEach((char, index) => {
        const refs = cellAt(index);
        if (refs.topText && refs.topText.textContent !== char) {
          settleCell(refs, char);
        }
      });
      finish();
      return;
    }

    if (!visible) return;

    const previousChars = splitCharacters(settledValueRef.current);
    const targetChars = splitCharacters(finalValue);
    const launchDelay = hasLaunchedRef.current ? 0 : timing.launchDelayMs;
    const hidden = row.hiddenColumns.length > 0 ? new Set(row.hiddenColumns) : null;

    if (denseRowTimeline) {
      const batches = new Map<number, {
        settles: PlannedCellSettle[];
        ticks: PlannedCellTick[];
      }>();
      const cancelTasks: Array<() => void> = [];
      const batchAt = (dueMs: number) => {
        const key = Math.max(0, Math.round(dueMs));
        let batch = batches.get(key);
        if (!batch) {
          batch = { settles: [], ticks: [] };
          batches.set(key, batch);
        }
        return batch;
      };
      let latestCompletionMs = 0;

      for (let digitIndex = 0; digitIndex < row.digitCount; digitIndex++) {
        if (hidden?.has(digitIndex)) continue;
        const prevChar = previousChars[digitIndex] ?? row.padChar;
        const targetChar = targetChars[digitIndex] ?? row.padChar;
        if (prevChar === targetChar && !row.rollEvenWhenSettled) continue;

        const refs = cellAt(digitIndex);
        const startDelay = launchDelay
          + row.startDelayMs
          + (rowIndex * timing.rowStaggerMs)
          + (digitIndex * timing.digitStaggerMs);
        const plan = planCellTimeline({
          alphabet: alphabetFor(digitIndex),
          forceFullRotation: row.rollEvenWhenSettled,
          padChar: row.padChar,
          prevChar,
          startDelay,
          targetChar,
          timing,
        });
        for (const tick of plan.ticks) batchAt(tick.dueMs).ticks.push({ ...tick, refs, column: digitIndex });
        if (plan.ticks.length > 0) {
          batchAt(plan.settleMs).settles.push({ char: plan.finalChar, dueMs: plan.settleMs, refs });
        }
        latestCompletionMs = Math.max(latestCompletionMs, plan.completionMs);
      }

      // A late frame can flush multiple cells' ticks and settles at once.
      // Map insertion order follows the cells, not their deadlines.
      for (const [dueMs, batch] of [...batches].sort(([a], [b]) => a - b)) {
        const cancelTask = scheduleAnimationTask(dueMs, () => {
          if (animationRunRef.current !== runId) return;
          for (const tick of batch.ticks) {
            writeFaces(tick.refs, tick.fromChar, tick.toChar);
            triggerFlap(tick.refs, tick.animationMs);
          }
          // One flap per tick in the batch; the engine fans them into a riffle.
          if (sound) {
            const flaps = Math.min(batch.ticks.length, 8);
            for (let i = 0; i < flaps; i++) {
              playFlapClack({ column: batch.ticks[i]!.column, columns: row.digitCount });
            }
          }
          for (const settle of batch.settles) {
            settleCell(settle.refs, settle.char);
          }
        });
        cancelTasks.push(cancelTask);
      }

      if (latestCompletionMs > 0) {
        cancelTasks.push(scheduleAnimationTask(latestCompletionMs, finish));
      } else {
        finish();
      }

      return () => {
        animationRunRef.current += 1;
        for (const cancelTask of cancelTasks) cancelTask();
      };
    }

    const cancelTasks: Array<() => void> = [];
    let latestCompletionMs = 0;

    for (let digitIndex = 0; digitIndex < row.digitCount; digitIndex++) {
      if (hidden?.has(digitIndex)) continue;
      const prevChar = previousChars[digitIndex] ?? row.padChar;
      const targetChar = targetChars[digitIndex] ?? row.padChar;
      if (prevChar === targetChar && !row.rollEvenWhenSettled) continue;

      const alphabet = alphabetFor(digitIndex);
      const ticks = tickPlan(prevChar, targetChar, alphabet, timing, row.padChar, row.rollEvenWhenSettled);
      if (ticks.length === 0) continue;

      const refs = cellAt(digitIndex);
      const startDelay = launchDelay
        + row.startDelayMs
        + (rowIndex * timing.rowStaggerMs)
        + (digitIndex * timing.digitStaggerMs);
      let scheduledAt = startDelay;
      let walkIdx = charIndex(prevChar, alphabet, row.padChar);

      for (const tick of ticks) {
        const fromChar = alphabet[walkIdx] ?? row.padChar;
        const nextIdx = (walkIdx + 1) % alphabet.length;
        const toChar = alphabet[nextIdx] ?? row.padChar;
        const cancelTask = scheduleAnimationTask(scheduledAt, () => {
          if (animationRunRef.current !== runId) return;
          writeFaces(refs, fromChar, toChar);
          triggerFlap(refs, tick.animationMs);
          if (sound) playFlapClack({ column: digitIndex, columns: row.digitCount });
        });
        cancelTasks.push(cancelTask);
        scheduledAt += tick.gapMs;
        walkIdx = nextIdx;
      }

      const finalChar = alphabet[walkIdx] ?? row.padChar;
      const cancelSettle = scheduleAnimationTask(scheduledAt, () => {
        if (animationRunRef.current !== runId) return;
        settleCell(refs, finalChar);
      });
      cancelTasks.push(cancelSettle);
      latestCompletionMs = Math.max(latestCompletionMs, scheduledAt);
    }

    if (latestCompletionMs > 0) {
      cancelTasks.push(scheduleAnimationTask(latestCompletionMs, finish));
    } else {
      finish();
    }

    return () => {
      animationRunRef.current += 1;
      for (const cancelTask of cancelTasks) cancelTask();
    };
  }, [
    alphabetFor,
    animate,
    animationKey,
    cellAt,
    denseRowTimeline,
    finalValue,
    iconCellIndex,
    onComplete,
    row,
    row.digitCount,
    row.padChar,
    row.rollEvenWhenSettled,
    row.startDelayMs,
    rowIndex,
    visible,
  ]);

  const hiddenSet = new Set(row.hiddenColumns);
  const highlightSet = new Set(row.highlightColumns);
  return (
    <div
      ref={rootRef}
      className={["rsf-row", rowClassName, row.className].filter(Boolean).join(" ")}
      data-rsf-row={rowIndex}
      data-rsf-text-align={row.textAlign}
    >
      {Array.from({ length: row.digitCount }, (_, index) => {
        if (hiddenSet.has(index)) {
          return (
            <span
              aria-hidden="true"
              className="rsf-cell-hidden"
              data-rsf-hidden="true"
              key={`${rowIndex}-${index}-${row.digitCount}`}
            />
          );
        }
        const showIcon = Boolean(icon && index === iconCellIndex);
        return (
          <span
            aria-hidden="true"
            className="rsf-cell"
            data-rsf-highlight={highlightSet.has(index) ? "true" : undefined}
            key={`${rowIndex}-${index}-${row.digitCount}`}
          >
            <span className="rsf-face rsf-face-top" ref={(node) => { cellAt(index).topFace = node; }}>
              <span ref={(node) => { cellAt(index).topText = node; }} />
              {showIcon ? <span className="rsf-icon">{icon}</span> : null}
            </span>
            <span className="rsf-face rsf-face-bottom" ref={(node) => { cellAt(index).bottomFace = node; }}>
              <span ref={(node) => { cellAt(index).bottomText = node; }} />
              {showIcon ? <span className="rsf-icon">{icon}</span> : null}
            </span>
            <span className="rsf-face rsf-face-next-full" ref={(node) => { cellAt(index).nextFullFace = node; }}>
              <span ref={(node) => { cellAt(index).nextFullText = node; }} />
              {showIcon ? <span className="rsf-icon">{icon}</span> : null}
            </span>
            <span className="rsf-face rsf-face-next-half" ref={(node) => { cellAt(index).nextHalfFace = node; }}>
              <span ref={(node) => { cellAt(index).nextHalfText = node; }} />
              {showIcon ? <span className="rsf-icon">{icon}</span> : null}
            </span>
          </span>
        );
      })}
    </div>
  );
}

// Inline row props and previously overridden lines can be rebuilt on any render.
// Preserve identity for equal rows so each renderer can keep its active work.
function useStableRows(rows: NormalizedRow[]) {
  const committed = useRef<NormalizedRow[]>([]);
  const stable = useMemo(() => {
    const previous = committed.current;
    const next = rows.map((row, index) => {
      const old = previous[index];
      if (!old || old === row) return row;
      const equal = (Object.keys(row) as (keyof NormalizedRow)[]).every((key) => {
        const a = old[key];
        const b = row[key];
        return a === b || (Array.isArray(a) && Array.isArray(b)
          && a.length === b.length && a.every((value, i) => value === b[i]));
      });
      return equal ? old : row;
    });
    return next.length === previous.length && next.every((row, i) => row === previous[i])
      ? previous : next;
  }, [rows]);
  useIsomorphicLayoutEffect(() => { committed.current = stable; }, [stable]);
  return stable;
}

function SplitFlapDisplayImpl({
  alphabet,
  animate = true,
  animationKey = 0,
  ariaLabel,
  className,
  digitCount,
  hiddenColumns,
  highlightColumns,
  icon,
  iconPlacement = null,
  onAnimationComplete,
  padChar = DEFAULT_PAD_CHAR,
  renderer = "webgl",
  rollEvenWhenSettled = false,
  rowClassName,
  rows,
  seamLines = 2,
  sound = false,
  startWhenVisible = true,
  style,
  textAlign,
  timing,
  value = "",
  verticalAlign = "top",
  visibilityThreshold = 0.35,
}: SplitFlapDisplayProps, ref: ForwardedRef<SplitFlapDisplayHandle>) {
  const normalizedRows = useMemo(
    () => normalizeRows({ alphabet, digitCount, hiddenColumns, highlightColumns, padChar, rollEvenWhenSettled, rows, textAlign, value, verticalAlign }),
    [alphabet, digitCount, hiddenColumns, highlightColumns, padChar, rollEvenWhenSettled, rows, textAlign, value, verticalAlign],
  );

  // Values pushed through the imperative handle, keyed by line (row) index. They
  // override the matching prop-derived row until changed, so a `setLine` call
  // replaces the value at that index until the next override or remount.
  const [lineOverrides, setLineOverrides] = useState<Map<number, string | number>>(() => new Map());

  useImperativeHandle(ref, () => ({
    setLine(line, lineValue) {
      setLineOverrides((prev) => new Map(prev).set(line, lineValue));
    },
    setLines(updates) {
      // One state update commits every line at once, so the batch animates
      // together like a single transaction instead of line-by-line.
      setLineOverrides((prev) => {
        const next = new Map(prev);
        for (const update of updates) next.set(update.line, update.value);
        return next;
      });
    },
  }), []);

  const fittedRows = useMemo(() => {
    if (lineOverrides.size === 0) return normalizedRows;
    return normalizedRows.map((row, index) => {
      if (!lineOverrides.has(index)) return row;
      const override = lineOverrides.get(index)!;
      // Fit the override to the line's fixed width: cut off overflow rather than
      // letting the text wrap onto another line.
      const fitted = typeof override === "number"
        ? formatSplitFlapNumber(override, row.digitCount, {
          min: row.min,
          max: row.max,
          padChar: row.padChar === DEFAULT_PAD_CHAR ? "0" : row.padChar,
        })
        : fitSplitFlapText(String(override), row.digitCount, row.padChar, row.textAlign);
      return { ...row, value: fitted };
    });
  }, [normalizedRows, lineOverrides]);

  const effectiveRows = useStableRows(fittedRows);
  const autoStagger = automaticRowStaggerMs(normalizedRows);
  const resolvedTiming = useMemo(() => {
    const baseTiming = normalizeTiming(timing);
    if (timing?.rowStaggerMs !== undefined) return baseTiming;
    return {
      ...baseTiming,
      rowStaggerMs: autoStagger,
    };
  }, [autoStagger, timing]);
  const label = ariaLabel ?? effectiveRows.map(labelForRow).join("\n");
  const denseRowTimeline = renderer === "dom-batched";

  // Center a capital's ink on the seam in the DOM faces too. The glyph span is
  // line-box centered, so the engine-dependent metric differences are absorbed
  // by measuring the actual font (raster + font metrics) once and overriding
  // `--rsf-glyph-shift`. This keeps the DOM aligned with the canvas/WebGL
  // renderers, which center from the same measurement. The CSS @supports values
  // remain as the SSR / first-paint fallback.
  const domWrapperRef = useRef<HTMLDivElement | null>(null);
  const [glyphShiftEm, setGlyphShiftEm] = useState<number | null>(null);
  useIsomorphicLayoutEffect(() => {
    const el = domWrapperRef.current;
    if (!el) return;
    setGlyphShiftEm(domGlyphShiftEm(el));
  }, [renderer, className, style]);

  // Expose `seamLines` through the `--rsf-seam-lines` CSS variable so every
  // renderer honors it: the DOM faces read it directly in CSS, and the
  // canvas/WebGL renderers pick it up via `resolveBoardTheme`.
  const resolvedStyle = useMemo<CSSProperties>(() => {
    const merged: Record<string, unknown> = { ...style, "--rsf-seam-lines": seamLines };
    if (glyphShiftEm != null) merged["--rsf-glyph-shift"] = `${glyphShiftEm.toFixed(4)}em`;
    return merged as CSSProperties;
  }, [style, seamLines, glyphShiftEm]);

  // Register the new rows before child passive effects can report completion.
  // Keep finished rows across partial updates and count each batch only once.
  const currentBatch = useRef({ rows: effectiveRows, animationKey, animate, renderer, finished: false });
  const completed = useRef(new Set<number>());
  const callback = useRef(onAnimationComplete);
  useIsomorphicLayoutEffect(() => {
    callback.current = onAnimationComplete;
    const previous = currentBatch.current;

    if (previous.animationKey !== animationKey || previous.animate !== animate || previous.renderer !== renderer) {
      completed.current.clear();
    } else if (previous.rows !== effectiveRows) {
      for (const index of completed.current) {
        if (previous.rows[index] !== effectiveRows[index]) completed.current.delete(index);
      }
    } else {
      return;
    }
    currentBatch.current = { rows: effectiveRows, animationKey, animate, renderer, finished: false };
  }, [animate, animationKey, renderer, effectiveRows, onAnimationComplete]);

  const finishBatch = useCallback(() => {
    if (currentBatch.current.finished) return;
    currentBatch.current.finished = true;
    callback.current?.();
  }, []);
  const handleRowComplete = useCallback((index: number) => {
    completed.current.add(index);
    if (completed.current.size === currentBatch.current.rows.length) finishBatch();
  }, [finishBatch]);
  useEffect(() => {
    // Removing a row can leave only previously completed rows.
    if (completed.current.size === effectiveRows.length) finishBatch();
  }, [effectiveRows, finishBatch]);

  if (renderer === "canvas" || renderer === "webgl") {
    const ImperativeRenderer = renderer === "webgl" ? WebglSplitFlap : CanvasSplitFlap;
    return (
      <ImperativeRenderer
        animate={animate}
        animationKey={animationKey}
        ariaLabel={label}
        className={className}
        icon={icon}
        iconPlacement={iconPlacement}
        onAnimationComplete={finishBatch}
        renderer={renderer}
        rows={effectiveRows}
        sound={sound}
        startWhenVisible={startWhenVisible}
        style={resolvedStyle}
        timing={resolvedTiming}
        visibilityThreshold={visibilityThreshold}
      />
    );
  }

  return (
    <div
      ref={domWrapperRef}
      aria-label={label}
      className={["rsf-display", className].filter(Boolean).join(" ")}
      data-rsf-renderer={renderer}
      role="img"
      style={resolvedStyle}
    >
      {effectiveRows.map((row, rowIndex) => {
        const placement = iconPlacement && (iconPlacement.rowIndex ?? 0) === rowIndex
          ? iconPlacement
          : null;
        return (
          <SplitFlapRow
            animate={animate}
            animationKey={animationKey}
            denseRowTimeline={denseRowTimeline}
            icon={icon}
            iconBeforeChar={placement?.beforeChar}
            iconCellIndex={placement?.cellIndex ?? null}
            key={`${renderer}-${rowIndex}-${row.digitCount}`}
            onComplete={handleRowComplete}
            row={row}
            rowClassName={rowClassName}
            rowIndex={rowIndex}
            sound={sound}
            startWhenVisible={startWhenVisible}
            timing={resolvedTiming}
            visibilityThreshold={visibilityThreshold}
          />
        );
      })}
    </div>
  );
}

export const SplitFlapDisplay = forwardRef(SplitFlapDisplayImpl);
SplitFlapDisplay.displayName = "SplitFlapDisplay";

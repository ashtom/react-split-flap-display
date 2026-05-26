import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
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
  alphabetWithIcon,
  charIndex,
  fitSplitFlapText,
  formatSplitFlapNumber,
  normalizeAlphabet,
} from "./utils";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export type SplitFlapTiming = {
  tickMs: number;
  decelerationTailMs: number[];
  durationMs: number;
  digitStaggerMs: number;
  rowStaggerMs: number;
  launchDelayMs: number;
  iconTickMultiplier: number;
  iconPauseMs: number;
};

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
  icon?: ReactNode;
  iconPlacement?: SplitFlapIconPlacement | null;
  onAnimationComplete?: () => void;
  padChar?: string;
  rollEvenWhenSettled?: boolean;
  rowClassName?: string;
  startWhenVisible?: boolean;
  style?: CSSProperties;
  textAlign?: SplitFlapTextAlign;
  timing?: Partial<SplitFlapTiming>;
  visibilityThreshold?: number;
};

type NormalizedRow = {
  alphabet: string[];
  className?: string;
  digitCount: number;
  padChar: string;
  rollEvenWhenSettled: boolean;
  startDelayMs: number;
  textAlign?: SplitFlapTextAlign;
  value: string;
};

type CellRefs = {
  cell: HTMLSpanElement | null;
  flipVariant: boolean;
  topText: HTMLSpanElement | null;
  bottomText: HTMLSpanElement | null;
  nextFullText: HTMLSpanElement | null;
  nextHalfText: HTMLSpanElement | null;
  topFace: HTMLSpanElement | null;
  bottomFace: HTMLSpanElement | null;
  nextFullFace: HTMLSpanElement | null;
  nextHalfFace: HTMLSpanElement | null;
};

type Tick = {
  animationMs: number;
  gapMs: number;
};

type PlannedCellTick = {
  animationMs: number;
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

const DEFAULT_TIMING: SplitFlapTiming = {
  tickMs: 24,
  decelerationTailMs: [60, 95, 145, 180],
  durationMs: 600,
  digitStaggerMs: 55,
  rowStaggerMs: 0,
  launchDelayMs: 0,
  iconTickMultiplier: 10,
  iconPauseMs: 1000,
};

const AUTO_ROW_STAGGER_CELL_THRESHOLD = 144;
const AUTO_ROW_STAGGER_MAX_CELL_THRESHOLD = 216;
const AUTO_ROW_STAGGER_MIN_ROWS = 6;
const AUTO_ROW_STAGGER_MIN_MS = 48;
const AUTO_ROW_STAGGER_MAX_MS = 180;
const ROW_TIMELINE_CELL_THRESHOLD = 216;

function normalizeTiming(timing?: Partial<SplitFlapTiming>): SplitFlapTiming {
  return {
    ...DEFAULT_TIMING,
    ...timing,
    decelerationTailMs: timing?.decelerationTailMs?.length
      ? [...timing.decelerationTailMs]
      : [...DEFAULT_TIMING.decelerationTailMs],
  };
}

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

function normalizeRows({
  alphabet,
  digitCount,
  padChar,
  rollEvenWhenSettled,
  rows,
  textAlign,
  value,
}: Pick<SplitFlapDisplayProps, "alphabet" | "digitCount" | "padChar" | "rollEvenWhenSettled" | "rows" | "textAlign" | "value">): NormalizedRow[] {
  const sourceRows = rows && rows.length > 0 ? rows : [value ?? ""];
  const defaultPad = padChar ?? DEFAULT_PAD_CHAR;
  const defaultAlphabet = normalizeAlphabet(alphabet ?? DEFAULT_ALPHABET, defaultPad);

  return sourceRows.map((source) => {
    const config = rowConfigFrom(source);
    const rowPad = config.padChar ?? defaultPad;
    const rowAlphabet = normalizeAlphabet(config.alphabet ?? defaultAlphabet, rowPad);
    const rowDigitCount = config.digitCount ?? digitCount;
    const rowLength = config.length ?? rowDigitCount ?? String(config.value).length;
    const rowTextAlign = config.textAlign ?? textAlign;
    const formatted = typeof config.value === "number"
      ? formatSplitFlapNumber(config.value, rowDigitCount ?? rowLength, {
        max: config.max,
        min: config.min,
        padChar: rowPad === DEFAULT_PAD_CHAR ? "0" : rowPad,
      })
      : fitSplitFlapText(String(config.value), rowLength, rowPad, rowTextAlign);

    return {
      alphabet: rowAlphabet,
      className: config.className,
      digitCount: Array.from(formatted).length,
      padChar: rowPad,
      rollEvenWhenSettled: config.rollEvenWhenSettled ?? rollEvenWhenSettled ?? false,
      startDelayMs: config.startDelayMs ?? 0,
      textAlign: rowTextAlign,
      value: formatted,
    };
  });
}

function getCellRefs(cells: CellRefs[], index: number): CellRefs {
  let entry = cells[index];
  if (!entry) {
    entry = {
      cell: null,
      flipVariant: false,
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

function totalCellCount(rows: NormalizedRow[]) {
  return rows.reduce((sum, row) => sum + row.digitCount, 0);
}

function writeFaceText(textNode: HTMLSpanElement | null, faceNode: HTMLSpanElement | null, char: string) {
  const isIcon = char === ICON_SENTINEL;
  if (textNode) textNode.textContent = isIcon ? "" : char;
  if (!faceNode) return;
  if (isIcon) {
    faceNode.setAttribute("data-rff-icon", "true");
  } else {
    faceNode.removeAttribute("data-rff-icon");
  }
}

function writeFaces(refs: CellRefs, fromChar: string, toChar: string) {
  writeFaceText(refs.topText, refs.topFace, fromChar);
  writeFaceText(refs.bottomText, refs.bottomFace, fromChar);
  writeFaceText(refs.nextFullText, refs.nextFullFace, toChar);
  writeFaceText(refs.nextHalfText, refs.nextHalfFace, toChar);
}

function triggerFlip(refs: CellRefs, animationMs: number) {
  const { bottomFace, nextHalfFace } = refs;
  if (!bottomFace || !nextHalfFace) return;
  const duration = `${animationMs}ms`;
  const currentClass = refs.flipVariant ? "rff-cell-flipping-b" : "rff-cell-flipping-a";
  const previousClass = refs.flipVariant ? "rff-cell-flipping-a" : "rff-cell-flipping-b";
  refs.flipVariant = !refs.flipVariant;

  bottomFace.style.setProperty("--rff-flip-duration", duration);
  nextHalfFace.style.setProperty("--rff-flip-duration", duration);
  bottomFace.classList.remove(previousClass);
  nextHalfFace.classList.remove(previousClass);
  bottomFace.classList.add(currentClass);
  nextHalfFace.classList.add(currentClass);
}

function settleCell(refs: CellRefs, char: string) {
  writeFaces(refs, char, char);
  refs.bottomFace?.classList.remove("rff-cell-flipping-a", "rff-cell-flipping-b");
  refs.nextHalfFace?.classList.remove("rff-cell-flipping-a", "rff-cell-flipping-b");
}

function setIconOverlay(refs: CellRefs, active: boolean) {
  refs.cell?.classList.toggle("rff-cell-icon-active", active);
}

function tickPlan(
  prevChar: string,
  targetChar: string,
  alphabet: readonly string[],
  timing: SplitFlapTiming,
  padChar: string,
  forceFullRotation: boolean,
): Tick[] {
  const prevIdx = charIndex(prevChar, alphabet, padChar);
  const targetIdx = charIndex(targetChar, alphabet, padChar);
  const alphabetLength = alphabet.length;
  const rawDistance = ((targetIdx - prevIdx) % alphabetLength + alphabetLength) % alphabetLength;
  const distance = rawDistance === 0 && forceFullRotation ? alphabetLength : rawDistance;
  if (distance === 0) return [];

  const tail = [...timing.decelerationTailMs];
  const fastTicks = Math.max(0, distance - tail.length);
  const tailForDistance = tail.slice(Math.max(0, tail.length - distance));
  const baseTotal = fastTicks * timing.tickMs + tailForDistance.reduce((sum, ms) => sum + ms, 0);
  const surplus = Math.max(0, timing.durationMs - baseTotal);
  if (surplus > 0 && tailForDistance.length > 0) {
    tailForDistance[tailForDistance.length - 1] = (tailForDistance[tailForDistance.length - 1] ?? 0) + surplus;
  }

  const ticks: Tick[] = [];
  for (let step = 0; step < distance; step++) {
    const reachedIdx = (prevIdx + 1 + step) % alphabetLength;
    const isIcon = alphabet[reachedIdx] === ICON_SENTINEL;
    const tailStep = step - fastTicks;
    const baseAnimationMs = tailStep >= 0
      ? tailForDistance[tailStep] ?? timing.tickMs
      : timing.tickMs;
    const animationMs = isIcon ? baseAnimationMs * timing.iconTickMultiplier : baseAnimationMs;
    const gapMs = isIcon ? animationMs + timing.iconPauseMs : animationMs;
    ticks.push({ animationMs, gapMs });
  }
  return ticks;
}

function planCellTimeline({
  alphabet,
  refs,
  forceFullRotation,
  padChar,
  prevChar,
  startDelay,
  targetChar,
  timing,
}: {
  alphabet: readonly string[];
  forceFullRotation: boolean;
  padChar: string;
  prevChar: string;
  refs: CellRefs;
  startDelay: number;
  targetChar: string;
  timing: SplitFlapTiming;
}) {
  const ticks = tickPlan(prevChar, targetChar, alphabet, timing, padChar, forceFullRotation);
  const plannedTicks: PlannedCellTick[] = [];
  let scheduledAt = startDelay;
  let walkIdx = charIndex(prevChar, alphabet, padChar);

  for (const tick of ticks) {
    const fromChar = alphabet[walkIdx] ?? padChar;
    const nextIdx = (walkIdx + 1) % alphabet.length;
    const toChar = alphabet[nextIdx] ?? padChar;
    plannedTicks.push({
      animationMs: tick.animationMs,
      dueMs: scheduledAt,
      fromChar,
      refs,
      toChar,
    });
    scheduledAt += tick.gapMs;
    walkIdx = nextIdx;
  }

  return {
    finalChar: alphabet[walkIdx] ?? padChar,
    latestCompletionMs: ticks.length > 0 ? scheduledAt : 0,
    settle: ticks.length > 0
      ? {
        char: alphabet[walkIdx] ?? padChar,
        dueMs: scheduledAt,
        refs,
      }
      : null,
    ticks: plannedTicks,
  };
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
  onComplete?: () => void;
  row: NormalizedRow;
  rowClassName?: string;
  rowIndex: number;
  startWhenVisible: boolean;
  timing: SplitFlapTiming;
  visibilityThreshold: number;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cellsRef = useRef<CellRefs[]>([]);
  const settledValueRef = useRef<string>("".padStart(row.digitCount, row.padChar));
  const animationRunRef = useRef(0);
  const previousAnimationKeyRef = useRef(animationKey);
  const hasLaunchedRef = useRef(false);
  const previousDigitCountRef = useRef(row.digitCount);
  const [visible, setVisible] = useState(!startWhenVisible);
  const finalValue = row.value;
  const useIconOverlay = denseRowTimeline && Boolean(icon);
  const cellAt = useCallback((index: number) => getCellRefs(cellsRef.current, index), []);
  const alphabetFor = useCallback(
    (digitIndex: number) => {
      if (!useIconOverlay && icon && digitIndex === iconCellIndex) {
        return alphabetWithIcon(row.alphabet, iconBeforeChar ?? "0");
      }
      return row.alphabet;
    },
    [icon, iconBeforeChar, iconCellIndex, row.alphabet, useIconOverlay],
  );

  useIsomorphicLayoutEffect(() => {
    const initial = animate ? settledValueRef.current : finalValue;
    const chars = Array.from(initial.padEnd(row.digitCount, row.padChar));
    for (let i = 0; i < row.digitCount; i++) {
      const refs = cellAt(i);
      settleCell(refs, chars[i] ?? row.padChar);
      setIconOverlay(refs, false);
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

    const digitCountChanged = previousDigitCountRef.current !== row.digitCount;
    previousDigitCountRef.current = row.digitCount;
    const animationKeyChanged = animationKey !== previousAnimationKeyRef.current;
    previousAnimationKeyRef.current = animationKey;

    if (animationKeyChanged) {
      const blanks = "".padStart(row.digitCount, row.padChar);
      settledValueRef.current = blanks;
      for (let i = 0; i < row.digitCount; i++) {
        const refs = cellAt(i);
        settleCell(refs, row.padChar);
        setIconOverlay(refs, false);
      }
    }

    if (!animate || digitCountChanged) {
      settledValueRef.current = finalValue;
      Array.from(finalValue).forEach((char, index) => settleCell(cellAt(index), char));
      onComplete?.();
      return;
    }

    if (settledValueRef.current === finalValue && !row.rollEvenWhenSettled) {
      Array.from(finalValue).forEach((char, index) => {
        const refs = cellAt(index);
        if (refs.topText && refs.topText.textContent !== char) {
          settleCell(refs, char);
        }
      });
      onComplete?.();
      return;
    }

    if (!visible) return;

    const prevValue = settledValueRef.current;
    settledValueRef.current = finalValue;
    const launchDelay = hasLaunchedRef.current ? 0 : timing.launchDelayMs;
    hasLaunchedRef.current = true;

    if (denseRowTimeline) {
      const batches = new Map<number, {
        iconOff: CellRefs[];
        iconOn: CellRefs[];
        settles: PlannedCellSettle[];
        ticks: PlannedCellTick[];
      }>();
      const cancelTasks: Array<() => void> = [];
      const batchAt = (dueMs: number) => {
        const key = Math.max(0, Math.round(dueMs));
        let batch = batches.get(key);
        if (!batch) {
          batch = { iconOff: [], iconOn: [], settles: [], ticks: [] };
          batches.set(key, batch);
        }
        return batch;
      };
      let latestCompletionMs = 0;

      for (let digitIndex = 0; digitIndex < row.digitCount; digitIndex++) {
        const prevChar = prevValue[digitIndex] ?? row.padChar;
        const targetChar = finalValue[digitIndex] ?? row.padChar;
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
          refs,
          startDelay,
          targetChar,
          timing,
        });
        for (const tick of plan.ticks) batchAt(tick.dueMs).ticks.push(tick);
        if (plan.settle) batchAt(plan.settle.dueMs).settles.push(plan.settle);
        latestCompletionMs = Math.max(latestCompletionMs, plan.latestCompletionMs);

        if (useIconOverlay && icon && digitIndex === iconCellIndex) {
          const overlayStart = startDelay + Math.max(0, timing.durationMs * 0.45);
          const overlayEnd = overlayStart + Math.min(timing.iconPauseMs, Math.max(350, timing.durationMs));
          batchAt(overlayStart).iconOn.push(refs);
          batchAt(overlayEnd).iconOff.push(refs);
          latestCompletionMs = Math.max(latestCompletionMs, overlayEnd);
        }
      }

      for (const [dueMs, batch] of batches) {
        const cancelTask = scheduleAnimationTask(dueMs, () => {
          if (animationRunRef.current !== runId) return;
          for (const refs of batch.iconOn) setIconOverlay(refs, true);
          for (const tick of batch.ticks) {
            writeFaces(tick.refs, tick.fromChar, tick.toChar);
            triggerFlip(tick.refs, tick.animationMs);
          }
          for (const settle of batch.settles) {
            settleCell(settle.refs, settle.char);
          }
          for (const refs of batch.iconOff) setIconOverlay(refs, false);
        });
        cancelTasks.push(cancelTask);
      }

      if (latestCompletionMs > 0) {
        const cancelComplete = scheduleAnimationTask(latestCompletionMs, () => {
          if (animationRunRef.current === runId) onComplete?.();
        });
        cancelTasks.push(cancelComplete);
      } else {
        onComplete?.();
      }

      return () => {
        animationRunRef.current += 1;
        for (const cancelTask of cancelTasks) cancelTask();
        for (const batch of batches.values()) {
          for (const refs of batch.iconOn) setIconOverlay(refs, false);
        }
      };
    }

    const cancelTasks: Array<() => void> = [];
    let latestCompletionMs = 0;

    for (let digitIndex = 0; digitIndex < row.digitCount; digitIndex++) {
      const prevChar = prevValue[digitIndex] ?? row.padChar;
      const targetChar = finalValue[digitIndex] ?? row.padChar;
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
          triggerFlip(refs, tick.animationMs);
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
      const cancelComplete = scheduleAnimationTask(latestCompletionMs, () => {
        if (animationRunRef.current === runId) onComplete?.();
      });
      cancelTasks.push(cancelComplete);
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
    icon,
    iconCellIndex,
    onComplete,
    row,
    row.digitCount,
    row.padChar,
    row.rollEvenWhenSettled,
    row.startDelayMs,
    rowIndex,
    timing,
    useIconOverlay,
    visible,
  ]);

  return (
    <div
      ref={rootRef}
      className={["rff-row", rowClassName, row.className].filter(Boolean).join(" ")}
      data-rff-row={rowIndex}
      data-rff-text-align={row.textAlign}
    >
      {Array.from({ length: row.digitCount }, (_, index) => {
        const showIcon = Boolean(icon && index === iconCellIndex);
        return (
          <span
            aria-hidden="true"
            className="rff-cell"
            key={`${rowIndex}-${index}-${row.digitCount}`}
            ref={(node) => { cellAt(index).cell = node; }}
          >
            <span className="rff-face rff-face-top" ref={(node) => { cellAt(index).topFace = node; }}>
              <span ref={(node) => { cellAt(index).topText = node; }} />
              {showIcon ? <span className="rff-icon">{icon}</span> : null}
            </span>
            <span className="rff-face rff-face-bottom" ref={(node) => { cellAt(index).bottomFace = node; }}>
              <span ref={(node) => { cellAt(index).bottomText = node; }} />
              {showIcon ? <span className="rff-icon">{icon}</span> : null}
            </span>
            <span className="rff-face rff-face-next-full" ref={(node) => { cellAt(index).nextFullFace = node; }}>
              <span ref={(node) => { cellAt(index).nextFullText = node; }} />
              {showIcon ? <span className="rff-icon">{icon}</span> : null}
            </span>
            <span className="rff-face rff-face-next-half" ref={(node) => { cellAt(index).nextHalfFace = node; }}>
              <span ref={(node) => { cellAt(index).nextHalfText = node; }} />
              {showIcon ? <span className="rff-icon">{icon}</span> : null}
            </span>
            {showIcon && useIconOverlay ? <span className="rff-cell-icon-overlay">{icon}</span> : null}
          </span>
        );
      })}
    </div>
  );
}

export function SplitFlapDisplay({
  alphabet,
  animate = true,
  animationKey = 0,
  ariaLabel,
  className,
  digitCount,
  icon,
  iconPlacement = null,
  onAnimationComplete,
  padChar = DEFAULT_PAD_CHAR,
  rollEvenWhenSettled = false,
  rowClassName,
  rows,
  startWhenVisible = true,
  style,
  textAlign,
  timing,
  value = "",
  visibilityThreshold = 0.35,
}: SplitFlapDisplayProps) {
  const normalizedRows = useMemo(
    () => normalizeRows({ alphabet, digitCount, padChar, rollEvenWhenSettled, rows, textAlign, value }),
    [alphabet, digitCount, padChar, rollEvenWhenSettled, rows, textAlign, value],
  );
  const resolvedTiming = useMemo(() => {
    const baseTiming = normalizeTiming(timing);
    if (timing?.rowStaggerMs !== undefined) return baseTiming;
    return {
      ...baseTiming,
      rowStaggerMs: automaticRowStaggerMs(normalizedRows),
    };
  }, [normalizedRows, timing]);
  const completeRowsRef = useRef(new Set<number>());
  const label = ariaLabel ?? normalizedRows.map((row) => row.value).join("\n");
  const denseRowTimeline = totalCellCount(normalizedRows) >= ROW_TIMELINE_CELL_THRESHOLD;

  useEffect(() => {
    completeRowsRef.current = new Set();
  }, [animationKey, normalizedRows]);

  const handleRowComplete = useCallback((rowIndex: number) => {
    completeRowsRef.current.add(rowIndex);
    if (completeRowsRef.current.size >= normalizedRows.length) {
      onAnimationComplete?.();
    }
  }, [normalizedRows.length, onAnimationComplete]);

  return (
    <div
      aria-label={label}
      className={["rff-display", className].filter(Boolean).join(" ")}
      role="img"
      style={style}
    >
      {normalizedRows.map((row, rowIndex) => {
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
            key={`${rowIndex}-${row.digitCount}`}
            onComplete={() => handleRowComplete(rowIndex)}
            row={row}
            rowClassName={rowClassName}
            rowIndex={rowIndex}
            startWhenVisible={startWhenVisible}
            timing={resolvedTiming}
            visibilityThreshold={visibilityThreshold}
          />
        );
      })}
    </div>
  );
}

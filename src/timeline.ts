import { ICON_SENTINEL, type SplitFlapTextAlign, charIndex } from "./utils";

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

export type NormalizedRow = {
  alphabet: string[];
  className?: string;
  digitCount: number;
  min?: number;
  max?: number;
  /** Column indices (0-based) rendered as empty space instead of a flap card. */
  hiddenColumns: number[];
  /** Column indices (0-based) recolored with the highlight theme (e.g. delays). */
  highlightColumns: number[];
  padChar: string;
  rollEvenWhenSettled: boolean;
  startDelayMs: number;
  textAlign?: SplitFlapTextAlign;
  value: string;
};

export const DEFAULT_TIMING: SplitFlapTiming = {
  tickMs: 24,
  decelerationTailMs: [60, 95, 145, 180],
  durationMs: 600,
  digitStaggerMs: 55,
  rowStaggerMs: 0,
  launchDelayMs: 0,
  iconTickMultiplier: 10,
  iconPauseMs: 1000,
};

const DENSE_ICON_SEQUENCE_TICK_MS = 140;
const DENSE_ICON_SEQUENCE_TICKS = 3;

export function normalizeTiming(timing?: Partial<SplitFlapTiming>): SplitFlapTiming {
  return {
    ...DEFAULT_TIMING,
    ...timing,
    decelerationTailMs: timing?.decelerationTailMs?.length
      ? [...timing.decelerationTailMs]
      : [...DEFAULT_TIMING.decelerationTailMs],
  };
}

export type Tick = {
  animationMs: number;
  gapMs: number;
};

/**
 * Computes the per-step flip timing to roll `prevChar` to `targetChar` through
 * `alphabet`. Each entry describes one flip's animation length and the gap to
 * the next flip (longer for the icon sentinel so the overlay can be read).
 */
export function tickPlan(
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

export type PlannedTick = {
  animationMs: number;
  dueMs: number;
  fromChar: string;
  toChar: string;
};

export type CellTimeline = {
  initialChar: string;
  finalChar: string;
  ticks: PlannedTick[];
  /** Time (ms from animation start) at which the cell settles on its final char. */
  settleMs: number;
  /** Latest meaningful time for this cell; equals settleMs (0 when nothing animates). */
  completionMs: number;
};

/**
 * Expands a tick plan into an absolutely-timed cell timeline. Both the DOM
 * batched scheduler and the imperative canvas/webgl renderers consume this so
 * that timing (including icon dwell) stays identical across renderers.
 */
export function planCellTimeline({
  alphabet,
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
  startDelay: number;
  targetChar: string;
  timing: SplitFlapTiming;
}): CellTimeline {
  const ticks = tickPlan(prevChar, targetChar, alphabet, timing, padChar, forceFullRotation);
  const plannedTicks: PlannedTick[] = [];
  let scheduledAt = startDelay;
  let walkIdx = charIndex(prevChar, alphabet, padChar);
  let postIconTicks = 0;

  for (const tick of ticks) {
    const fromChar = alphabet[walkIdx] ?? padChar;
    const nextIdx = (walkIdx + 1) % alphabet.length;
    const toChar = alphabet[nextIdx] ?? padChar;
    if (fromChar === ICON_SENTINEL) {
      postIconTicks = Math.max(postIconTicks, DENSE_ICON_SEQUENCE_TICKS);
    }
    const animationMs = postIconTicks > 0
      ? Math.max(tick.animationMs, DENSE_ICON_SEQUENCE_TICK_MS)
      : tick.animationMs;
    const gapMs = postIconTicks > 0
      ? Math.max(tick.gapMs, DENSE_ICON_SEQUENCE_TICK_MS)
      : tick.gapMs;
    plannedTicks.push({ animationMs, dueMs: scheduledAt, fromChar, toChar });
    scheduledAt += gapMs;
    walkIdx = nextIdx;
    if (postIconTicks > 0) postIconTicks -= 1;
  }

  const finalChar = alphabet[walkIdx] ?? padChar;
  return {
    initialChar: alphabet[charIndex(prevChar, alphabet, padChar)] ?? padChar,
    finalChar,
    ticks: plannedTicks,
    settleMs: ticks.length > 0 ? scheduledAt : 0,
    completionMs: ticks.length > 0 ? scheduledAt : 0,
  };
}

export type CellVisual =
  | { flapping: false; char: string }
  | { flapping: true; fromChar: string; toChar: string; progress: number };

/**
 * Returns what a cell should show at `elapsedMs` (ms since animation start).
 * Pure and renderer-agnostic — the canvas and webgl renderers call this once
 * per cell per frame to decide whether to draw a settled glyph or a flip.
 */
export function sampleCell(timeline: CellTimeline, elapsedMs: number): CellVisual {
  const { ticks } = timeline;
  if (ticks.length === 0 || elapsedMs >= timeline.settleMs) {
    return { flapping: false, char: timeline.finalChar };
  }
  const first = ticks[0]!;
  if (elapsedMs < first.dueMs) {
    return { flapping: false, char: timeline.initialChar };
  }

  let active = first;
  for (const tick of ticks) {
    if (tick.dueMs <= elapsedMs) {
      active = tick;
    } else {
      break;
    }
  }

  const flapEnd = active.dueMs + active.animationMs;
  if (elapsedMs < flapEnd) {
    const progress = active.animationMs > 0
      ? Math.min(1, Math.max(0, (elapsedMs - active.dueMs) / active.animationMs))
      : 1;
    return { flapping: true, fromChar: active.fromChar, toChar: active.toChar, progress };
  }
  return { flapping: false, char: active.toChar };
}

import assert from "node:assert/strict";
import test from "node:test";
import {
  ICON_SENTINEL,
  alphabetWithIcon,
  normalizeAlphabet,
  planCellTimeline,
  sampleCell,
  tickPlan,
} from "../dist/index.js";

const TIMING = {
  tickMs: 24,
  decelerationTailMs: [60, 95, 145, 180],
  durationMs: 600,
  digitStaggerMs: 55,
  rowStaggerMs: 0,
  launchDelayMs: 0,
  iconTickMultiplier: 10,
  iconPauseMs: 1000,
};

const ALPHABET = normalizeAlphabet(" ABCDEFGHIJKLMNOPQRSTUVWXYZ♥0123456789");

test("tickPlan returns no ticks when already settled", () => {
  assert.deepEqual(tickPlan("A", "A", ALPHABET, TIMING, " ", false), []);
});

test("tickPlan forces a full rotation when requested for a settled cell", () => {
  const ticks = tickPlan("A", "A", ALPHABET, TIMING, " ", true);
  assert.equal(ticks.length, ALPHABET.length);
});

test("tickPlan steps exactly the alphabet distance forward", () => {
  // " " -> "C" is 3 steps in the default alphabet (space, A, B, C).
  const ticks = tickPlan(" ", "C", ALPHABET, TIMING, " ", false);
  assert.equal(ticks.length, 3);
});

test("planCellTimeline produces increasing due times and a settle", () => {
  const plan = planCellTimeline({
    alphabet: ALPHABET,
    forceFullRotation: false,
    padChar: " ",
    prevChar: " ",
    startDelay: 100,
    targetChar: "C",
    timing: TIMING,
  });
  assert.equal(plan.initialChar, " ");
  assert.equal(plan.finalChar, "C");
  assert.equal(plan.ticks.length, 3);
  assert.equal(plan.ticks[0].dueMs, 100);
  for (let i = 1; i < plan.ticks.length; i++) {
    assert.ok(plan.ticks[i].dueMs > plan.ticks[i - 1].dueMs, "due times increase");
  }
  assert.ok(plan.settleMs >= plan.ticks.at(-1).dueMs);
  assert.equal(plan.completionMs, plan.settleMs);
});

test("planCellTimeline walks the alphabet from -> to per tick", () => {
  const plan = planCellTimeline({
    alphabet: ALPHABET,
    forceFullRotation: false,
    padChar: " ",
    prevChar: " ",
    startDelay: 0,
    targetChar: "C",
    timing: TIMING,
  });
  assert.deepEqual(plan.ticks.map((t) => t.fromChar), [" ", "A", "B"]);
  assert.deepEqual(plan.ticks.map((t) => t.toChar), ["A", "B", "C"]);
});

test("planCellTimeline dwells on the icon sentinel", () => {
  const alphabet = alphabetWithIcon(ALPHABET, "0");
  const iconIndex = alphabet.indexOf(ICON_SENTINEL);
  const beforeIcon = alphabet[iconIndex - 1];
  // Roll from the char before the icon to the char after, crossing the sentinel.
  const plan = planCellTimeline({
    alphabet,
    forceFullRotation: false,
    padChar: " ",
    prevChar: beforeIcon,
    startDelay: 0,
    targetChar: "0",
    timing: TIMING,
  });
  const iconTick = plan.ticks.find((t) => t.toChar === ICON_SENTINEL);
  assert.ok(iconTick, "a tick lands on the icon sentinel");
  // The icon flip is slowed by the multiplier.
  assert.ok(iconTick.animationMs >= TIMING.tickMs * TIMING.iconTickMultiplier - 1);
});

test("sampleCell is static before the first tick and after settle", () => {
  const plan = planCellTimeline({
    alphabet: ALPHABET,
    forceFullRotation: false,
    padChar: " ",
    prevChar: " ",
    startDelay: 200,
    targetChar: "C",
    timing: TIMING,
  });
  const before = sampleCell(plan, 0);
  assert.equal(before.flipping, false);
  assert.equal(before.char, " ");

  const after = sampleCell(plan, plan.settleMs + 10);
  assert.equal(after.flipping, false);
  assert.equal(after.char, "C");
});

test("sampleCell reports an in-progress flip with bounded progress", () => {
  const plan = planCellTimeline({
    alphabet: ALPHABET,
    forceFullRotation: false,
    padChar: " ",
    prevChar: " ",
    startDelay: 0,
    targetChar: "C",
    timing: TIMING,
  });
  const firstTick = plan.ticks[0];
  const mid = sampleCell(plan, firstTick.dueMs + firstTick.animationMs / 2);
  assert.equal(mid.flipping, true);
  assert.equal(mid.fromChar, " ");
  assert.equal(mid.toChar, "A");
  assert.ok(mid.progress > 0 && mid.progress < 1);
});

test("sampleCell holds the settled char between ticks (icon pause)", () => {
  const alphabet = alphabetWithIcon(ALPHABET, "0");
  const iconIndex = alphabet.indexOf(ICON_SENTINEL);
  const beforeIcon = alphabet[iconIndex - 1];
  const plan = planCellTimeline({
    alphabet,
    forceFullRotation: false,
    padChar: " ",
    prevChar: beforeIcon,
    startDelay: 0,
    targetChar: "0",
    timing: TIMING,
  });
  const iconTick = plan.ticks.find((t) => t.toChar === ICON_SENTINEL);
  // Just after the icon flip finishes there is a long pause showing the icon.
  const duringPause = sampleCell(plan, iconTick.dueMs + iconTick.animationMs + 10);
  assert.equal(duringPause.flipping, false);
  assert.equal(duringPause.char, ICON_SENTINEL);
});

test("sampleCell returns the final char when nothing animates", () => {
  const plan = planCellTimeline({
    alphabet: ALPHABET,
    forceFullRotation: false,
    padChar: " ",
    prevChar: "A",
    startDelay: 0,
    targetChar: "A",
    timing: TIMING,
  });
  assert.equal(plan.ticks.length, 0);
  const visual = sampleCell(plan, 0);
  assert.equal(visual.flipping, false);
  assert.equal(visual.char, "A");
});

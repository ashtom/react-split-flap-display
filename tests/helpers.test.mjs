import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_ALPHABET,
  ICON_SENTINEL,
  alphabetWithIcon,
  charIndex,
  fitSplitFlapText,
  formatSplitFlapNumber,
  normalizeAlphabet,
} from "../dist/index.js";

test("formatSplitFlapNumber pads and caps numeric displays", () => {
  assert.equal(formatSplitFlapNumber(42, 4), "0042");
  assert.equal(formatSplitFlapNumber(12000, 4), "9999");
  assert.equal(formatSplitFlapNumber(-5, 4), "0000");
});

test("fitSplitFlapText pads and truncates rows", () => {
  assert.equal(fitSplitFlapText("TURN", 8), "TURN    ");
  assert.equal(fitSplitFlapText("TURN", 8, " ", "center"), "  TURN  ");
  assert.equal(fitSplitFlapText("TURN", 8, " ", "right"), "    TURN");
  assert.equal(fitSplitFlapText("SEARCHABLE", 6), "SEARCH");
});

test("normalizeAlphabet dedupes and preserves pad character first", () => {
  assert.deepEqual(normalizeAlphabet("ABCA", " "), [" ", "A", "B", "C"]);
  assert.equal(normalizeAlphabet(DEFAULT_ALPHABET).at(0), " ");
});

test("alphabetWithIcon inserts the icon before the requested character", () => {
  const alphabet = normalizeAlphabet(" ABC012");
  assert.deepEqual(alphabetWithIcon(alphabet, "0"), [" ", "A", "B", "C", ICON_SENTINEL, "0", "1", "2"]);
  assert.equal(charIndex(ICON_SENTINEL, alphabetWithIcon(alphabet, "0")), 4);
});

test("DEFAULT_ALPHABET ends with the period and colon glyphs", () => {
  assert.ok(DEFAULT_ALPHABET.endsWith(".:"), "'.' and ':' are appended at the end");
  const normalized = normalizeAlphabet(DEFAULT_ALPHABET);
  assert.ok(normalized.includes("."));
  assert.ok(normalized.includes(":"));
});

test("cell widths count whole emoji and combining characters", () => {
  assert.deepEqual(normalizeAlphabet("👩🏽‍💻🇫🇷é"), [" ", "👩🏽‍💻", "🇫🇷", "é"]);
  assert.equal(fitSplitFlapText("👩🏽‍💻ABC", 2), "👩🏽‍💻A");
  assert.equal(formatSplitFlapNumber(5, 3, { padChar: "🟪" }), "🟪🟪5");
});

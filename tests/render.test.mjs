import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SplitFlapDisplay } from "../dist/index.js";

function render(props) {
  return renderToStaticMarkup(h(SplitFlapDisplay, props));
}

const countMatches = (html, pattern) => (html.match(pattern) || []).length;

for (const renderer of ["dom", "dom-batched", "dom-fold"]) {
  test(`${renderer}: renders DOM faces, renderer attribute, and one cell per character`, () => {
    const html = render({ renderer, rows: ["AB", "CD"], animate: false, startWhenVisible: false });
    assert.match(html, new RegExp(`data-rsf-renderer="${renderer}"`));
    assert.match(html, /role="img"/);
    assert.equal(countMatches(html, /class="rsf-cell"/g), 4, "2 rows x 2 cells");
    // Each cell renders the four flip faces.
    assert.equal(countMatches(html, /rsf-face-next-half/g), 4);
  });
}

for (const renderer of ["canvas", "webgl"]) {
  test(`${renderer}: renders a single canvas with an accessible label`, () => {
    const html = render({ renderer, rows: ["HELLO"], animate: false, startWhenVisible: false });
    assert.match(html, /<canvas/);
    assert.equal(countMatches(html, /<canvas/g), 1, "one canvas layer for the whole board");
    assert.match(html, /role="img"/);
    assert.match(html, /aria-label="HELLO"/);
  });
}

test("webgl falls back to a canvas during SSR (no WebGL available)", () => {
  // Both canvas and webgl produce a single <canvas>; the fallback must not throw.
  const html = render({ renderer: "webgl", value: "X", animate: false, startWhenVisible: false });
  assert.match(html, /<canvas/);
});

test("every renderer accepts the icon overlay without throwing", () => {
  const icon = h("svg", { viewBox: "0 0 32 32" }, h("path", { d: "M0 0h32v32H0z" }));
  for (const renderer of ["dom", "dom-batched", "dom-fold", "canvas", "webgl"]) {
    const html = render({
      renderer,
      rows: ["MARVIN"],
      icon,
      iconPlacement: { cellIndex: 0, beforeChar: "M" },
      animate: false,
      startWhenVisible: false,
    });
    assert.ok(html.length > 0, `${renderer} renders with an icon`);
  }
});

test("text alignment is reflected per row on the DOM renderer", () => {
  const html = render({
    renderer: "dom",
    rows: [{ value: "HI", length: 6, textAlign: "right" }],
    animate: false,
    startWhenVisible: false,
  });
  assert.match(html, /data-rsf-text-align="right"/);
});

test("verticalAlign repositions the content block across surrounding blank rows", () => {
  // padChar "." makes the blank rows visible in the aria-label (rows joined by \n).
  const rows = [
    { value: "X", length: 1, padChar: "." },
    { value: "", length: 1, padChar: "." },
    { value: "", length: 1, padChar: "." },
  ];
  const labelOf = (verticalAlign) =>
    render({ rows, verticalAlign, animate: false, startWhenVisible: false })
      .match(/aria-label="([^"]*)"/)[1];

  assert.equal(labelOf(undefined), "X\n.\n.", "defaults to top");
  assert.equal(labelOf("top"), "X\n.\n.");
  assert.equal(labelOf("center"), ".\nX\n.");
  assert.equal(labelOf("bottom"), ".\n.\nX");
});

test("verticalAlign keeps interior blank rows between content in place", () => {
  const rows = [
    { value: "", length: 1, padChar: "." },
    { value: "X", length: 1, padChar: "." },
    { value: "", length: 1, padChar: "." },
    { value: "Y", length: 1, padChar: "." },
    { value: "", length: 1, padChar: "." },
  ];
  const html = render({ rows, verticalAlign: "center", animate: false, startWhenVisible: false });
  // The block "X . Y" stays contiguous; the two outer blanks split evenly.
  assert.equal(html.match(/aria-label="([^"]*)"/)[1], ".\nX\n.\nY\n.");
});

test("number formatting + digitCount pads the accessible label", () => {
  const html = render({ value: 42, digitCount: 4, animate: false, startWhenVisible: false });
  assert.match(html, /aria-label="0042"/);
});

test("custom className is preserved alongside rsf-display", () => {
  for (const renderer of ["dom", "canvas", "webgl"]) {
    const html = render({ renderer, value: "A", className: "flight-wall", animate: false, startWhenVisible: false });
    assert.match(html, /class="rsf-display flight-wall"/);
  }
});

test("seamLines drives the --rsf-seam-lines CSS variable on every renderer", () => {
  for (const renderer of ["dom", "canvas", "webgl"]) {
    const single = render({ renderer, value: "A", seamLines: 1, animate: false, startWhenVisible: false });
    assert.match(single, /--rsf-seam-lines:\s*1/, `${renderer} should emit a 1-line center gap`);
    // Default keeps the original two-line gap.
    const dflt = render({ renderer, value: "A", animate: false, startWhenVisible: false });
    assert.match(dflt, /--rsf-seam-lines:\s*2/, `${renderer} should default to a 2-line center gap`);
  }
});

test("hidden columns render as spacers, not flap cells, and still consume a character", () => {
  const html = render({
    renderer: "dom",
    rows: [{ value: "abcde", hiddenColumns: [2] }],
    animate: false,
    startWhenVisible: false,
  });
  // 5 columns: 4 flap cells + 1 hidden spacer for "abcde" with column 2 hidden.
  assert.equal(countMatches(html, /class="rsf-cell"/g), 4);
  assert.equal(countMatches(html, /class="rsf-cell-hidden"/g), 1);
});

test("highlight columns get the highlight data attribute on the DOM renderer", () => {
  const html = render({
    renderer: "dom",
    rows: [{ value: "DELAYED", length: 7, highlightColumns: [0, 1] }],
    animate: false,
    startWhenVisible: false,
  });
  // Two highlighted cells carry the attribute; the rest omit it.
  assert.equal(countMatches(html, /data-rsf-highlight="true"/g), 2);
});

test("hidden columns are reported as a gap in the accessible label", () => {
  // Column 2 ('c') is hidden, so the label reads "ab de" rather than "abcde".
  for (const renderer of ["dom", "canvas"]) {
    const html = render({
      renderer,
      rows: [{ value: "abcde", hiddenColumns: [2] }],
      animate: false,
      startWhenVisible: false,
    });
    assert.match(html, /aria-label="ab de"/);
  }
});

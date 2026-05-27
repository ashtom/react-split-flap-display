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
    assert.match(html, new RegExp(`data-rff-renderer="${renderer}"`));
    assert.match(html, /role="img"/);
    assert.equal(countMatches(html, /class="rff-cell"/g), 4, "2 rows x 2 cells");
    // Each cell renders the four flip faces.
    assert.equal(countMatches(html, /rff-face-next-half/g), 4);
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
  assert.match(html, /data-rff-text-align="right"/);
});

test("number formatting + digitCount pads the accessible label", () => {
  const html = render({ value: 42, digitCount: 4, animate: false, startWhenVisible: false });
  assert.match(html, /aria-label="0042"/);
});

test("custom className is preserved alongside rff-display", () => {
  for (const renderer of ["dom", "canvas", "webgl"]) {
    const html = render({ renderer, value: "A", className: "flight-wall", animate: false, startWhenVisible: false });
    assert.match(html, /class="rff-display flight-wall"/);
  }
});

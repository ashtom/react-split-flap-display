import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";

// A DOM is required to mount the component and exercise the ref handle — the
// other suites render to static markup, which never commits refs or effects.
const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { createElement: h, createRef, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { SplitFlapDisplay } = await import("../dist/index.js");

function mount(props) {
  const container = dom.window.document.createElement("div");
  dom.window.document.body.appendChild(container);
  const ref = createRef();
  const root = createRoot(container);
  // animate:false settles synchronously, so every assertion below is
  // deterministic without driving the requestAnimationFrame loop. These tests
  // inspect the per-cell DOM structure, so pin the DOM renderer regardless of
  // the component's default.
  act(() => root.render(h(SplitFlapDisplay, { renderer: "dom", animate: false, startWhenVisible: false, ref, ...props })));
  return { container, ref, root };
}

const label = (container) => container.querySelector(".rsf-display").getAttribute("aria-label");

function rowChars(container, rowIndex) {
  const row = container.querySelectorAll(".rsf-row")[rowIndex];
  return [...row.querySelectorAll(".rsf-cell .rsf-face-top > span:first-child")]
    .map((span) => span.textContent)
    .join("");
}

test("setLine rolls one line and truncates overflow instead of wrapping", () => {
  const { container, ref, root } = mount({
    rows: [{ value: "AAA", length: 3 }, { value: "BBB", length: 3 }],
  });
  assert.equal(label(container), "AAA\nBBB");

  act(() => ref.current.setLine(1, "XY"));
  // Line 0 is left untouched; line 1 is fitted to its width.
  assert.equal(rowChars(container, 0), "AAA");
  assert.equal(rowChars(container, 1), "XY ");

  act(() => ref.current.setLine(0, "TOOLONG"));
  // Cut off to the line's three cells rather than spilling onto another line.
  assert.equal(rowChars(container, 0), "TOO");
  assert.equal(rowChars(container, 1), "XY ");

  act(() => root.unmount());
});

test("setLines commits several line updates as one atomic batch", () => {
  const { container, ref, root } = mount({
    rows: [{ value: "AAA", length: 3 }, { value: "BBB", length: 3 }, { value: "CCC", length: 3 }],
  });

  act(() => ref.current.setLines([{ line: 0, value: "P" }, { line: 2, value: "Q" }]));
  assert.equal(label(container), "P  \nBBB\nQ  ");
  assert.equal(rowChars(container, 0), "P  ");
  assert.equal(rowChars(container, 1), "BBB");
  assert.equal(rowChars(container, 2), "Q  ");

  act(() => root.unmount());
});

test("setLine accepts a number and fits it to the line width", () => {
  const { container, ref, root } = mount({
    rows: [{ value: 0, digitCount: 4 }],
  });
  act(() => ref.current.setLine(0, 42));
  assert.equal(rowChars(container, 0), "0042");
  act(() => root.unmount());
});

test("highlight columns persist across an imperative line update", () => {
  const { container, ref, root } = mount({
    rows: [{ value: "OK", length: 7, highlightColumns: [0, 1] }],
  });
  const highlighted = () => container.querySelectorAll('.rsf-cell[data-rsf-highlight="true"]').length;
  assert.equal(highlighted(), 2);

  act(() => ref.current.setLine(0, "DELAYED"));
  assert.equal(rowChars(container, 0), "DELAYED");
  assert.equal(highlighted(), 2, "highlight survives the value change");

  act(() => root.unmount());
});

test("hidden columns mount as spacers and skip the consumed character", () => {
  const { container, root } = mount({
    rows: [{ value: "abcde", length: 5, hiddenColumns: [2] }],
  });
  const row = container.querySelector(".rsf-row");
  assert.equal(row.querySelectorAll(".rsf-cell").length, 4, "4 visible flap cells");
  assert.equal(row.querySelectorAll(".rsf-cell-hidden").length, 1, "1 hidden spacer");
  // The hidden column 2 ('c') is consumed, so only a, b, d, e are drawn.
  assert.equal(rowChars(container, 0), "abde");
  assert.equal(label(container), "ab de");
  act(() => root.unmount());
});

test("numeric overrides use each row's bounds, width and padding", () => {
  const { container, ref, root } = mount({
    rows: [{ value: 1, digitCount: 3, min: 5, max: 25 }, { value: 2, digitCount: 2, max: 12 }],
  });
  act(() => ref.current.setLine(0, 99));
  assert.equal(label(container), "025\n02");
  act(() => ref.current.setLines([{ line: 0, value: -1 }, { line: 1, value: 100 }]));
  assert.equal(label(container), "005\n12");
  act(() => root.unmount());
});

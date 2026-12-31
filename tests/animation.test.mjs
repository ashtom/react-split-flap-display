import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";

const { window } = new JSDOM("<!doctype html><body></body>");
const frames = new Map();
const observers = new Set();
let now = 0;
let id = 0;
window.requestAnimationFrame = (fn) => {
  frames.set(++id, fn);
  return id;
};
window.cancelAnimationFrame = (key) => frames.delete(key);
// Exercise the real controller without requiring a GPU or a canvas rasterizer.
window.HTMLCanvasElement.prototype.getContext = () => null;
Object.assign(globalThis, {
  window,
  document: window.document,
  requestAnimationFrame: window.requestAnimationFrame,
  cancelAnimationFrame: window.cancelAnimationFrame,
  getComputedStyle: window.getComputedStyle.bind(window),
  IS_REACT_ACT_ENVIRONMENT: true,
  IntersectionObserver: class {
    constructor(fn) { this.fn = fn; }
    observe() { observers.add(this); }
    disconnect() { observers.delete(this); }
  },
});
Object.defineProperty(performance, "now", { value: () => now });

const { createElement: h, createRef, act, StrictMode } = await import("react");
const { createRoot } = await import("react-dom/client");
const { SplitFlapDisplay } = await import("../dist/index.js");

function advance(ms) {
  now += ms;
  const pending = [...frames.values()];
  frames.clear();
  act(() => pending.forEach((fn) => fn(now)));
}

function board(t, renderer, initial) {
  const container = document.createElement("div");
  const root = createRoot(container);
  const ref = createRef();
  let calls = 0;
  const render = (props) => act(() => root.render(h(StrictMode, null, h(SplitFlapDisplay, {
    renderer, ref, startWhenVisible: false, ...initial, ...props,
    onAnimationComplete: props?.onAnimationComplete ?? (() => calls++),
  }))));
  render();
  t.after(() => {
    act(() => root.unmount());
    advance(0);
    assert.equal(observers.size, 0);
    assert.equal(frames.size, 0);
  });
  return { container, ref, render, calls: () => calls };
}

for (const renderer of ["canvas", "dom", "dom-batched", "dom-fold"]) {
  test(`${renderer}: visibility preserves launch delay, then completes once`, (t) => {
    const { calls, render } = board(t, renderer, {
      value: "A", startWhenVisible: true, timing: { launchDelayMs: 500 },
    });
    advance(2000);
    assert.equal(calls(), 0);
    act(() => observers.forEach((o) => o.fn([{ isIntersecting: true, intersectionRatio: 1 }])));
    advance(1099);
    assert.equal(calls(), 0);
    advance(1);
    assert.equal(calls(), 1);
    render({ animationKey: 1 });
    advance(600);
    assert.equal(calls(), 2);
  });

  test(`${renderer}: a second update keeps the first line's deadline`, (t) => {
    const { calls, ref } = board(t, renderer, {
      rows: [{ value: "", length: 1, startDelayMs: 1000 }, " "],
    });
    assert.equal(calls(), 1);
    act(() => ref.current.setLine(0, "A"));
    advance(300);
    act(() => ref.current.setLine(1, "B"));
    advance(601);
    assert.equal(calls(), 1, "still waiting for the delayed first line");
    advance(699);
    assert.equal(calls(), 2, "first line kept its original start time");
    act(() => ref.current.setLines([{ line: 1, value: "C" }]));
    advance(600);
    assert.equal(calls(), 3, "already settled rows count towards completion");
  });

  test(`${renderer}: new inline props preserve a running row and use the latest callback`, (t) => {
    const { calls, render } = board(t, renderer, {
      rows: [{ value: "A", startDelayMs: 500 }, " "], timing: { durationMs: 800 },
    });
    advance(300);
    let latest = 0;
    render({
      rows: [{ value: "A", startDelayMs: 500 }, "B"], timing: { durationMs: 800 },
      onAnimationComplete: () => latest++,
    });
    advance(999);
    assert.equal(latest, 0);
    advance(1);
    assert.equal(latest, 1);
    assert.equal(calls(), 0);
  });

  test(`${renderer}: updating another row does not replay full rotations`, (t) => {
    const { calls, ref } = board(t, renderer, {
      alphabet: " AB", rows: [{ value: "A", rollEvenWhenSettled: true, startDelayMs: 1000 }, " "],
    });
    advance(1600);
    assert.equal(calls(), 1);
    act(() => ref.current.setLine(1, "B"));
    advance(600);
    assert.equal(calls(), 2);
  });

  test(`${renderer}: static batches fire once even with fresh props and Strict Mode`, (t) => {
    const { calls, render, ref } = board(t, renderer, { animate: false, rows: ["A", "B"] });
    assert.equal(calls(), 1);
    render({ rows: ["A", "B"] });
    assert.equal(calls(), 1);
    act(() => ref.current.setLines([{ line: 0, value: "C" }, { line: 1, value: "D" }]));
    assert.equal(calls(), 2);
  });
}

for (const renderer of ["dom", "dom-batched"]) {
  test(`${renderer}: astral characters occupy one cell throughout a roll`, (t) => {
    const { container, ref, calls } = board(t, renderer, {
      alphabet: " 🚀A", value: "🚀A", timing: { digitStaggerMs: 0 },
    });
    const chars = () => [...container.querySelectorAll(".rsf-face-top > span:first-child")]
      .map((el) => el.textContent);
    advance(600);
    assert.deepEqual(chars(), ["🚀", "A"]);
    act(() => ref.current.setLine(0, "A🚀"));
    advance(600);
    assert.deepEqual(chars(), ["A", "🚀"]);
    assert.equal(calls(), 2);
  });
}

import assert from "node:assert/strict";
import test from "node:test";
import { foldPieces, layoutBoard, paintCard } from "../dist/index.js";

const theme = {
  fontPx: 100,
  fontFamily: "monospace",
  fontWeight: "700",
  faceBg: "#fff",
  faceColor: "#000",
  border: "#000",
  borderSubtle: "#000",
  seam: "#ccc",
  seamShadow: "#aaa",
  seamLines: 2,
  bottomEdge: "#bbb",
  radiusPx: 4,
  cellWidthPx: 100,
  cellHeightPx: 120,
  colGapPx: 10,
  rowGapPx: 20,
};

// A minimal 2D-context stub that tracks the transform matrix (so getTransform
// reflects any pre-translate the caller set) and records fillRect calls tagged
// with the active fillStyle. Enough to exercise paintCard's seam block without a
// real canvas: in Node, capBaselineY takes its no-document fallback path.
function recordingCtx() {
  let m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const stack = [];
  const fills = [];
  let fillStyle = "";
  const noop = () => {};
  return {
    fills,
    get fillStyle() { return fillStyle; },
    set fillStyle(v) { fillStyle = v; },
    strokeStyle: "", lineWidth: 1, font: "", textAlign: "", textBaseline: "",
    clearRect: noop, beginPath: noop, moveTo: noop, arcTo: noop, closePath: noop,
    fill: noop, stroke: noop, fillText: noop, drawImage: noop, clip: noop, rect: noop,
    save() { stack.push({ ...m }); },
    restore() { m = stack.pop() ?? m; },
    translate(x, y) { m = { ...m, e: m.e + m.a * x + m.c * y, f: m.f + m.b * x + m.d * y }; },
    scale(sx, sy) { m = { ...m, a: m.a * sx, b: m.b * sx, c: m.c * sy, d: m.d * sy }; },
    setTransform(a, b, c, d, e, f) { m = { a, b, c, d, e, f }; },
    getTransform() { return { ...m }; },
    fillRect(x, y, w, h) { fills.push({ x, y, w, h, style: fillStyle }); },
  };
}

const rowOf = (count, textAlign) => ({
  alphabet: [" "],
  digitCount: count,
  padChar: " ",
  rollEvenWhenSettled: false,
  startDelayMs: 0,
  textAlign,
  value: "",
});

test("layoutBoard widens to the longest row and stacks rows with the row gap", () => {
  const layout = layoutBoard([rowOf(3), rowOf(2)], theme);
  // widest row: 3 cells -> 3*100 + 2*10 = 320
  assert.equal(layout.width, 320);
  // height: 2 rows of 120 + one 20 gap = 260
  assert.equal(layout.height, 260);
  assert.equal(layout.rows.length, 2);
  assert.equal(layout.rows[0].cells.length, 3);
  assert.equal(layout.rows[1].cells[0].y, 140); // second row starts after 120 + 20
});

test("layoutBoard positions cells left/center/right within the board width", () => {
  const board = layoutBoard(
    [rowOf(3), rowOf(1, "left"), rowOf(1, "center"), rowOf(1, "right")],
    theme,
  );
  const width = board.width; // 320
  assert.equal(board.rows[1].cells[0].x, 0); // left
  assert.equal(board.rows[2].cells[0].x, (width - 100) / 2); // center
  assert.equal(board.rows[3].cells[0].x, width - 100); // right
});

test("layoutBoard defaults undefined alignment to centered", () => {
  const board = layoutBoard([rowOf(3), rowOf(1)], theme);
  assert.equal(board.rows[1].cells[0].x, (board.width - 100) / 2);
});

test("layoutBoard renders hidden columns as narrowed gaps that keep their slot", () => {
  const row = { ...rowOf(3, "left"), hiddenColumns: [1] };
  const layout = layoutBoard([row], theme);
  const cells = layout.rows[0].cells;
  // 3 slots survive; the middle one is the narrowed hidden column.
  assert.equal(cells.length, 3);
  assert.equal(cells[1].hidden, true);
  assert.equal(cells[1].w, 49); // 0.49 * 100
  assert.equal(cells[0].hidden, false);
  assert.equal(cells[2].hidden, false);
  // col0 (100) + gap (10) + hidden (49) + gap (10) = 169 for the third column.
  assert.equal(cells[2].x, 169);
  // Row width: 100 + 49 + 100 + 2*10 gaps = 269.
  assert.equal(layout.width, 269);
});

test("layoutBoard flags highlighted columns without changing their geometry", () => {
  const row = { ...rowOf(3, "left"), highlightColumns: [0, 2] };
  const cells = layoutBoard([row], theme).rows[0].cells;
  assert.equal(cells[0].highlight, true);
  assert.equal(cells[1].highlight, false);
  assert.equal(cells[2].highlight, true);
  // Highlight only recolors — every cell keeps its full width.
  assert.equal(cells[0].w, 100);
  assert.equal(cells[2].w, 100);
});

test("foldPieces shows the source fully at progress 0", () => {
  const pieces = foldPieces(0);
  // next-full (to), bottom (from, full, scaleY 1), top (from, top half)
  const fromFull = pieces.find((p) => p.source === "from" && p.portion === "full");
  assert.ok(fromFull);
  assert.equal(fromFull.scaleY, 1);
  // no incoming top yet
  assert.ok(!pieces.some((p) => p.source === "to" && p.portion === "topHalf"));
});

test("foldPieces is a clean split at the midpoint", () => {
  const pieces = foldPieces(0.5);
  // the old full card has folded away (scaleY 0 -> omitted) and the new top has not arrived
  assert.ok(!pieces.some((p) => p.source === "from" && p.portion === "full"));
  assert.ok(!pieces.some((p) => p.source === "to" && p.portion === "topHalf"));
  // destination full + static source top remain
  assert.ok(pieces.some((p) => p.source === "to" && p.portion === "full"));
  assert.ok(pieces.some((p) => p.source === "from" && p.portion === "topHalf"));
});

test("foldPieces folds the destination top fully in at progress 1", () => {
  const pieces = foldPieces(1);
  const toTop = pieces.find((p) => p.source === "to" && p.portion === "topHalf");
  assert.ok(toTop);
  assert.equal(toTop.scaleY, 1);
  assert.equal(toTop.pivot, "seam");
});

test("foldPieces scaleY values move monotonically across the flip", () => {
  const fromScale = (p) => foldPieces(p).find((x) => x.source === "from" && x.portion === "full")?.scaleY ?? 0;
  const toScale = (p) => foldPieces(p).find((x) => x.source === "to" && x.portion === "topHalf")?.scaleY ?? 0;
  assert.ok(fromScale(0.1) > fromScale(0.3)); // old card shrinks
  assert.ok(toScale(0.7) < toScale(0.9)); // new top grows
});

test("paintCard draws the seam in the caller's atlas slot, not the atlas origin", () => {
  // Reproduces the WebGL atlas path: each card is pre-translated to its slot in
  // device pixels, then the context is dpr-scaled, then painted. The seam must
  // land inside that slot. The regressed code reset to setTransform(identity)
  // and dropped the translate, pinning every seam to slot (0,0).
  const dpr = 2;
  const w = theme.cellWidthPx;
  const h = theme.cellHeightPx;
  const cDev = Math.round((h / 2) * dpr); // 120
  const t = Math.max(1, Math.round(dpr)); // 2
  const ctx = recordingCtx();

  // Two slots at distinct device-pixel origins, as rebuildAtlas lays them out.
  const slots = [{ px: 0, py: 0 }, { px: 240, py: 360 }];
  for (const { px, py } of slots) {
    ctx.fills.length = 0;
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(dpr, dpr);
    paintCard(ctx, w, h, "H", theme, null, dpr);
    ctx.restore();

    const seam = ctx.fills.find((r) => r.style === theme.seam);
    const shadow = ctx.fills.find((r) => r.style === theme.seamShadow);
    assert.ok(seam, "seam line should be drawn");
    assert.ok(shadow, "seam shadow should be drawn (seamLines >= 2)");
    // Offset by the slot's device-pixel origin — the core of the fix.
    assert.deepEqual(
      { x: seam.x, y: seam.y },
      { x: px, y: py + cDev },
      `seam belongs in slot (${px}, ${py})`,
    );
    assert.deepEqual(
      { x: shadow.x, y: shadow.y },
      { x: px, y: py + cDev - t },
      `seam shadow belongs in slot (${px}, ${py})`,
    );
  }
});

test("paintCard seam stays at the origin for a single-sprite (no pre-translate) context", () => {
  // The 2D-canvas path scales by dpr but never translates, so m.e === m.f === 0
  // and the device-snapping behaves exactly as before the fix.
  const dpr = 2;
  const w = theme.cellWidthPx;
  const h = theme.cellHeightPx;
  const ctx = recordingCtx();
  ctx.scale(dpr, dpr);
  paintCard(ctx, w, h, "H", theme, null, dpr);
  const seam = ctx.fills.find((r) => r.style === theme.seam);
  assert.ok(seam);
  assert.deepEqual({ x: seam.x, y: seam.y }, { x: 0, y: Math.round((h / 2) * dpr) });
});

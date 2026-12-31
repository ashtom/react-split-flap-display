import { ICON_SENTINEL } from "../utils";
import type { CellVisual, NormalizedRow } from "../timeline";
import { capBaselineY } from "./centering";

/** Resolved visual properties read from the wrapper's computed style. */
export type BoardTheme = {
  fontPx: number;
  fontFamily: string;
  fontWeight: string;
  faceBg: string;
  faceColor: string;
  highlightColor: string;
  border: string;
  borderSubtle: string;
  seam: string;
  seamShadow: string;
  /** Height of the center gap in lines: 2 (seam + shadow) or 1 (seam only). */
  seamLines: number;
  bottomEdge: string;
  radiusPx: number;
  cellWidthPx: number;
  cellHeightPx: number;
  colGapPx: number;
  rowGapPx: number;
};

export type CellRect = { x: number; y: number; w: number; h: number; hidden?: boolean; highlight?: boolean };
export type RowLayout = { rowIndex: number; cells: CellRect[] };
export type BoardLayout = { width: number; height: number; rows: RowLayout[] };

/**
 * Width of a hidden column relative to a normal cell. A hidden column draws
 * nothing but still reserves space so visible neighbors keep their position.
 * Kept in sync with the `--rsf-hidden-width` ratio in `styles.css`.
 */
export const HIDDEN_COLUMN_WIDTH_RATIO = 0.49;

const FALLBACK = {
  faceBg: "#f7f7f2",
  faceColor: "#191919",
  highlightColor: "#f5c518",
  border: "rgba(0,0,0,0.22)",
  borderSubtle: "rgba(0,0,0,0.14)",
  seam: "#d7d7d7",
  seamShadow: "#b8b8b8",
  seamLines: 2,
  bottomEdge: "#bdbdbd",
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
  fontWeight: "700",
  cellWidthEm: 1.067,
  cellHeightEm: 1.333,
  colGapEm: 0.25,
  rowGapEm: 0.18,
  radiusRem: 0.25,
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function parseLength(value: string, fontPx: number, rootPx: number, fallbackPx: number): number {
  const v = value.trim();
  if (!v) return fallbackPx;
  const num = Number.parseFloat(v);
  if (Number.isNaN(num)) return fallbackPx;
  if (v.endsWith("rem")) return num * rootPx;
  if (v.endsWith("em")) return num * fontPx;
  return num;
}

export function resolveBoardTheme(el: HTMLElement): BoardTheme {
  const cs = getComputedStyle(el);
  const fontPx = Number.parseFloat(cs.fontSize) || 16;
  const rootPx = typeof document !== "undefined"
    ? Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    : 16;
  const prop = (name: string, fallback: string) => {
    const value = cs.getPropertyValue(name).trim();
    return value || fallback;
  };
  const rowGapComputed = Number.parseFloat(cs.rowGap);

  return {
    fontPx,
    fontFamily: cs.fontFamily || FALLBACK.fontFamily,
    fontWeight: cs.fontWeight || FALLBACK.fontWeight,
    faceBg: prop("--rsf-face-bg", FALLBACK.faceBg),
    faceColor: cs.color || prop("--rsf-face-color", FALLBACK.faceColor),
    highlightColor: prop("--rsf-highlight-color", FALLBACK.highlightColor),
    border: prop("--rsf-border", FALLBACK.border),
    borderSubtle: prop("--rsf-border-subtle", FALLBACK.borderSubtle),
    seam: prop("--rsf-seam", FALLBACK.seam),
    seamShadow: prop("--rsf-seam-shadow", FALLBACK.seamShadow),
    seamLines: Number.parseInt(prop("--rsf-seam-lines", ""), 10) === 1 ? 1 : FALLBACK.seamLines,
    bottomEdge: prop("--rsf-bottom-edge", FALLBACK.bottomEdge),
    radiusPx: parseLength(prop("--rsf-radius", ""), fontPx, rootPx, FALLBACK.radiusRem * rootPx),
    cellWidthPx: parseLength(prop("--rsf-cell-width", ""), fontPx, rootPx, FALLBACK.cellWidthEm * fontPx),
    cellHeightPx: parseLength(prop("--rsf-cell-height", ""), fontPx, rootPx, FALLBACK.cellHeightEm * fontPx),
    colGapPx: parseLength(prop("--rsf-gap", ""), fontPx, rootPx, FALLBACK.colGapEm * fontPx),
    rowGapPx: Number.isFinite(rowGapComputed) ? rowGapComputed : FALLBACK.rowGapEm * fontPx,
  };
}

// Two rows can have the same outer width but different gaps or cell positions.
export function rowLayoutSignature(rows: NormalizedRow[]): string {
  return JSON.stringify(rows.map((row) => [
    row.digitCount, row.textAlign, row.hiddenColumns, row.highlightColumns,
  ]));
}

export function layoutBoard(rows: NormalizedRow[], theme: BoardTheme): BoardLayout {
  const cw = theme.cellWidthPx;
  const ch = theme.cellHeightPx;
  const cg = theme.colGapPx;
  const rg = theme.rowGapPx;
  const hiddenW = cw * HIDDEN_COLUMN_WIDTH_RATIO;
  const colWidth = (hidden: Set<number>, i: number) => (hidden.has(i) ? hiddenW : cw);
  const rowWidth = (row: NormalizedRow, hidden: Set<number>) => {
    let w = 0;
    for (let i = 0; i < row.digitCount; i++) w += colWidth(hidden, i);
    return w + Math.max(0, row.digitCount - 1) * cg;
  };
  const hiddenSets = rows.map((row) => new Set(row.hiddenColumns ?? []));
  const width = rows.reduce((max, row, index) => Math.max(max, rowWidth(row, hiddenSets[index]!)), 0);

  let y = 0;
  const laidOut: RowLayout[] = rows.map((row, rowIndex) => {
    const hidden = hiddenSets[rowIndex]!;
    const highlight = new Set(row.highlightColumns ?? []);
    const rw = rowWidth(row, hidden);
    const align = row.textAlign ?? "center";
    const startX = align === "left" ? 0 : align === "right" ? width - rw : (width - rw) / 2;
    const cells: CellRect[] = [];
    let x = startX;
    for (let i = 0; i < row.digitCount; i++) {
      const isHidden = hidden.has(i);
      const w = colWidth(hidden, i);
      cells.push({ x, y, w, h: ch, hidden: isHidden, highlight: highlight.has(i) });
      x += w + cg;
    }
    y += ch + rg;
    return { rowIndex, cells };
  });

  return { width, height: rows.length > 0 ? y - rg : 0, rows: laidOut };
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Paints one settled card (background, border, seam, and glyph or icon) into a
 * context already scaled so 1 unit equals 1 CSS pixel. Used directly by the 2D
 * canvas renderer and to bake per-character textures for the WebGL renderer.
 */
export function paintCard(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  char: string,
  theme: BoardTheme,
  iconImage: CanvasImageSource | null,
  dpr = 1,
) {
  ctx.clearRect(0, 0, w, h);

  // The seam sits on the cell's middle, snapped to the device-pixel grid so the
  // hairlines stay crisp; the glyph's crossbar is centered on this same line.
  const mid = Math.round((h / 2) * dpr) / dpr;

  // Face background.
  roundRectPath(ctx, 0.5, 0.5, w - 1, h - 1, theme.radiusPx);
  ctx.fillStyle = theme.faceBg;
  ctx.fill();

  // Glyph or icon.
  if (char === ICON_SENTINEL) {
    if (iconImage) {
      const size = theme.fontPx * 0.8;
      ctx.drawImage(iconImage, (w - size) / 2, theme.fontPx * 0.267, size, size);
    }
  } else if (char.trim() !== "") {
    ctx.fillStyle = theme.faceColor;
    ctx.font = `${theme.fontWeight} ${theme.fontPx}px ${theme.fontFamily}`;
    ctx.textAlign = "center";
    // Place the alphabetic baseline so a capital's crossbar lands on the seam —
    // the same common baseline the DOM uses, so "." and ":" sit low to match.
    // The baseline comes from reading the actual baked raster at this size/DPR,
    // so it is correct in every engine and at every size; see ./centering.
    ctx.textBaseline = "alphabetic";
    ctx.fillText(char, w / 2, capBaselineY(mid, theme.fontPx, dpr, theme.fontWeight, theme.fontFamily));
  }

  // Center gap, drawn straddling the cell center in device pixels so it stays
  // crisp and lands on the crossbar (which is centered on the same row). The
  // 2-line gap puts the seam just below and the shadow just above; the 1-line
  // gap is a single line centered on the crossbar. Matches the DOM faces.
  ctx.save();
  // m.e/m.f carry the caller's translate in device pixels: the WebGL atlas path
  // pre-translates to this card's slot, while the 2D-canvas sprite has none
  // (m.e === m.f === 0). Snap to the device grid but keep that offset so the
  // seam lands in the correct slot instead of always at the atlas origin.
  const m = ctx.getTransform();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const wDev = Math.round(w * dpr);
  const cDev = Math.round((h / 2) * dpr);
  const t = Math.max(1, Math.round(dpr)); // one CSS px in device px
  ctx.fillStyle = theme.seam;
  ctx.fillRect(m.e, m.f + cDev, wDev, t);
  if (theme.seamLines >= 2) {
    ctx.fillStyle = theme.seamShadow;
    ctx.fillRect(m.e, m.f + cDev - t, wDev, t);
  }
  ctx.restore();

  // Border.
  roundRectPath(ctx, 0.5, 0.5, w - 1, h - 1, theme.radiusPx);
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Creates an offscreen, device-pixel-resolution sprite canvas for one character. */
export function createCardSprite(
  char: string,
  theme: BoardTheme,
  iconImage: CanvasImageSource | null,
  dpr: number,
): HTMLCanvasElement {
  const w = theme.cellWidthPx;
  const h = theme.cellHeightPx;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.scale(dpr, dpr);
    paintCard(ctx, w, h, char, theme, iconImage, dpr);
  }
  return canvas;
}

export type FoldPiece = {
  source: "from" | "to" | "char";
  portion: "full" | "topHalf";
  scaleY: number;
  pivot: "top" | "center" | "seam";
};

/**
 * The z-ordered pieces that compose a flip at `progress` (0..1). Mirrors the
 * four DOM faces: next-full (static destination), the old card folding away,
 * the static source top, and the new top folding in. Shared by both imperative
 * renderers so the canvas and webgl flips look identical.
 */
export function foldPieces(progress: number): FoldPiece[] {
  const s1 = clamp(1 - progress * 2, 0, 1);
  const s2 = clamp(progress * 2 - 1, 0, 1);
  const pieces: FoldPiece[] = [
    { source: "to", portion: "full", scaleY: 1, pivot: "top" },
  ];
  if (s1 > 0) pieces.push({ source: "from", portion: "full", scaleY: s1, pivot: "center" });
  pieces.push({ source: "from", portion: "topHalf", scaleY: 1, pivot: "top" });
  if (s2 > 0) pieces.push({ source: "to", portion: "topHalf", scaleY: s2, pivot: "seam" });
  return pieces;
}

function pivotY(rect: CellRect, pivot: FoldPiece["pivot"]): number {
  return pivot === "top" ? rect.y : rect.y + rect.h / 2;
}

function drawPiece(
  ctx: CanvasRenderingContext2D,
  rect: CellRect,
  sprite: CanvasImageSource & { width: number; height: number },
  piece: FoldPiece,
) {
  const destH = piece.portion === "full" ? rect.h : rect.h / 2;
  const srcH = piece.portion === "full" ? sprite.height : sprite.height / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, destH);
  ctx.clip();
  if (piece.scaleY !== 1) {
    const py = pivotY(rect, piece.pivot);
    ctx.translate(0, py);
    ctx.scale(1, piece.scaleY);
    ctx.translate(0, -py);
  }
  ctx.drawImage(sprite, 0, 0, sprite.width, srcH, rect.x, rect.y, rect.w, destH);
  ctx.restore();
}

type SpriteCanvas = HTMLCanvasElement;

/** Draws a cell's current visual (settled glyph or in-progress fold) onto the 2D canvas. */
export function drawCellVisual(
  ctx: CanvasRenderingContext2D,
  rect: CellRect,
  visual: CellVisual,
  getSprite: (char: string, highlighted: boolean) => SpriteCanvas,
) {
  const highlighted = rect.highlight ?? false;
  if (!visual.flapping) {
    drawPiece(ctx, rect, getSprite(visual.char, highlighted), { source: "char", portion: "full", scaleY: 1, pivot: "top" });
    return;
  }
  const fromSprite = getSprite(visual.fromChar, highlighted);
  const toSprite = getSprite(visual.toChar, highlighted);
  for (const piece of foldPieces(visual.progress)) {
    drawPiece(ctx, rect, piece.source === "to" ? toSprite : fromSprite, piece);
  }
}

/** Visual signature used by the canvas renderer to skip unchanged cells. */
export function visualSignature(visual: CellVisual): string {
  return visual.flapping
    ? `f|${visual.fromChar}|${visual.toChar}|${visual.progress.toFixed(3)}`
    : `s|${visual.char}`;
}

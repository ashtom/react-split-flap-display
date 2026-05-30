/**
 * Vertical glyph centering, measured from the actual rasterized output.
 *
 * The seam sits on the cell's vertical middle and the reference capital's
 * crossbar (its optical center) must land on it. Predicting that from font
 * metrics (`measureText`) or from a probe at a different size/DPR fails: the
 * numbers differ across Safari/Chrome/Firefox, and rasterization is non-linear
 * with size — so the glyph drifted off the seam, worst at the small default
 * size where one pixel is a big fraction of the cell.
 *
 * Instead we *bake the glyph exactly as it will render* — same font, same px,
 * same device-pixel ratio — and read back where its crossbar actually landed.
 * That is correct in every engine and at every size by construction. The
 * canvas/WebGL renderers use `capBaselineY`; the DOM faces use
 * `domGlyphShiftEm`, which combines the same crossbar reading with the DOM's
 * real (strut-measured) baseline so all renderers agree.
 */

// crossbar offset from the alphabetic baseline, in CSS px (negative = above),
// keyed by weight|family|px|dpr. Baked at the real size and DPR, then read back.
const crossbarCache = new Map<string, number>();
const FALLBACK_CROSSBAR_RATIO = -0.355; // ~ -capHeight/2 for a typical bold mono

function crossbarOffsetCss(fontWeight: string, fontFamily: string, fontPx: number, dpr: number): number {
  const px = Math.max(6, Math.round(fontPx));
  const ratio = Math.max(1, Math.round(dpr * 100) / 100);
  const key = `${fontWeight}|${fontFamily}|${px}|${ratio}`;
  const hit = crossbarCache.get(key);
  if (hit !== undefined) return hit;
  if (typeof document === "undefined") return FALLBACK_CROSSBAR_RATIO * fontPx;

  // Bake "H" the way the sprite does: a dpr-scaled context drawing at fontPx.
  const cssW = Math.ceil(px * 1.6);
  const cssH = px * 2.4;
  const baselineCss = cssH * 0.72;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(cssW * ratio);
  canvas.height = Math.round(cssH * ratio);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return FALLBACK_CROSSBAR_RATIO * fontPx;
  ctx.scale(ratio, ratio);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `${fontWeight} ${px}px ${fontFamily}`;
  ctx.fillText("H", cssW / 2, baselineCss);

  // Read the real device pixels. On the center column only the crossbar shows
  // ("H"'s stems are at the sides). Find its vertical center, merging any thin
  // antialiasing gap.
  const dw = canvas.width;
  const dh = canvas.height;
  const cx = Math.round((cssW / 2) * ratio);
  const data = ctx.getImageData(0, 0, dw, dh).data;
  const rowsWithInk: number[] = [];
  for (let y = 0; y < dh; y++) {
    if (data[(y * dw + cx) * 4 + 3]! > 40) rowsWithInk.push(y);
  }
  if (rowsWithInk.length === 0) return FALLBACK_CROSSBAR_RATIO * fontPx;
  const merge = Math.ceil(ratio) + 2;
  const runs: Array<[number, number]> = [];
  for (const y of rowsWithInk) {
    const last = runs[runs.length - 1];
    if (last && y - last[1] <= merge) last[1] = y;
    else runs.push([y, y]);
  }
  const baselineDev = baselineCss * ratio;
  const bar = runs.reduce((a, b) => {
    const da = Math.min(Math.abs(a[0] - baselineDev), Math.abs(a[1] - baselineDev));
    const db = Math.min(Math.abs(b[0] - baselineDev), Math.abs(b[1] - baselineDev));
    return db < da ? b : a;
  });
  const crossbarDev = (bar[0] + bar[1] + 1) / 2;
  const offsetCss = (crossbarDev - baselineDev) / ratio;
  crossbarCache.set(key, offsetCss);
  return offsetCss;
}

/**
 * Canvas/WebGL: the alphabetic baseline y (CSS px, in a context scaled by `dpr`)
 * that lands the crossbar on `mid` (the seam, already device-snapped).
 */
export function capBaselineY(mid: number, fontPx: number, dpr: number, fontWeight: string, fontFamily: string): number {
  const off = crossbarOffsetCss(fontWeight, fontFamily, fontPx, dpr);
  // The seam is drawn on a device-pixel row; land the crossbar on the same row.
  const seamDev = Math.round(mid * dpr);
  return seamDev / dpr - off;
}

function parseEm(value: string, fontPx: number, fallbackPx: number): number {
  const v = value.trim();
  const n = Number.parseFloat(v);
  if (Number.isNaN(n)) return fallbackPx;
  return v.endsWith("em") ? n * fontPx : (v.endsWith("px") ? n : n * fontPx);
}

/**
 * DOM: the `--rsf-glyph-shift` (in em) that lands the crossbar on the seam.
 * Measures the glyph span's real baseline with a strut probe, then offsets by
 * the actual crossbar position, so the DOM matches the canvas/WebGL renderers.
 */
export function domGlyphShiftEm(el: HTMLElement): number {
  if (typeof document === "undefined" || typeof getComputedStyle === "undefined") return -0.04;
  const cs = getComputedStyle(el);
  const fontPx = Number.parseFloat(cs.fontSize) || 16;
  const fontWeight = cs.fontWeight || "700";
  const fontFamily = cs.fontFamily || "monospace";
  const cellHeightPx = parseEm(cs.getPropertyValue("--rsf-cell-height"), fontPx, 1.333 * fontPx);
  const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;

  // Baseline of a line box the height of the cell (line-height = cell height),
  // measured from its top via a zero-height baseline-aligned strut.
  const probe = document.createElement("span");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText = `position:absolute;left:-9999px;top:0;visibility:hidden;display:block;`
    + `font-family:${fontFamily};font-weight:${fontWeight};font-size:${fontPx}px;`
    + `line-height:${cellHeightPx}px;white-space:nowrap;`;
  const strut = document.createElement("span");
  strut.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline;";
  probe.append(document.createTextNode("H"), strut);
  el.appendChild(probe);
  const baselineFromTop = strut.getBoundingClientRect().top - probe.getBoundingClientRect().top;
  el.removeChild(probe);

  const crossbarFromBaseline = crossbarOffsetCss(fontWeight, fontFamily, fontPx, dpr);
  // crossbar-from-top (no shift) = baselineFromTop + crossbarFromBaseline; want it
  // at cellHeight/2 (the seam). Shift the rest of the way.
  const shiftPx = cellHeightPx / 2 - (baselineFromTop + crossbarFromBaseline);
  return shiftPx / fontPx;
}

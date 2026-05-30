/**
 * Vertical glyph centering, measured from the real raster instead of from
 * `measureText()`'s bounding-box numbers.
 *
 * The split-flap seam sits on the cell's vertical middle, and a capital's ink
 * should be centered on it (the crossbar of "H" lands on the gap). The obvious
 * way — `measureText("H").actualBoundingBoxAscent` — returns *different* values
 * in Safari, Chrome, and Firefox, so the canvas/WebGL glyph drifted off the seam
 * differently per engine. Instead we rasterize a reference capital once and scan
 * its alpha channel for the real ink bounds: identical logic, identical result,
 * in every engine.
 *
 * Both the imperative renderers (canvas/WebGL, via `capBaselineY`) and the DOM
 * faces (via `domGlyphShiftEm`) derive from this single measurement, so every
 * renderer centers the glyph the same way.
 */

export type GlyphCentering = {
  /**
   * Reference-capital crossbar center relative to the alphabetic baseline, as a
   * fraction of font size (negative — it sits above the baseline). We center the
   * crossbar (the optical center) on the seam, not the ink box: across engines
   * the font stack can resolve to outlines whose ink box and crossbar differ, so
   * centering the crossbar is what keeps "the seam runs through the bar" true
   * everywhere.
   */
  capCenter: number;
  /**
   * translateY (in em) that centers the cap ink on the seam for the DOM faces,
   * whose glyph span is line-box centered with `line-height` = cell height.
   */
  domShiftEm: number;
};

// Sensible values for a typical bold monospace, used during SSR and if the
// canvas is unavailable. Refined by measurement on the client.
const FALLBACK: GlyphCentering = { capCenter: -0.355, domShiftEm: -0.04 };

// Keyed by `weight|family|fontPx`. Measuring at the real font size (rather than
// scaling a fixed-size probe) matters: engines such as Firefox don't rasterize
// glyphs linearly with size, so a probe at one size mispredicts another.
const cache = new Map<string, GlyphCentering>();

export function glyphCentering(fontWeight: string, fontFamily: string, fontPx: number): GlyphCentering {
  const size = Math.max(8, Math.round(fontPx));
  const key = `${fontWeight}|${fontFamily}|${size}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (typeof document === "undefined") return FALLBACK;

  const w = Math.round(size * 1.4);
  const h = size * 2;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return FALLBACK;

  const baseline = h * 0.72;
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
  ctx.fillText("H", w / 2, baseline);

  const data = ctx.getImageData(0, 0, w, h).data;
  // The crossbar is the ink on the center column (x = w/2), where "H"'s stems are
  // absent and only the bar shows. Find that run's vertical center.
  const cx = Math.round(w / 2);
  let top = -1;
  let bot = -1;
  for (let y = 0; y < h; y++) {
    if (data[(y * w + cx) * 4 + 3]! > 16) { if (top < 0) top = y; bot = y; }
  }
  if (top < 0) return FALLBACK;

  // +0.5 centers the run on the pixel rows it covers (rows `top`..`bot` span
  // `top`..`bot`+1 in continuous space).
  const capCenter = ((top + bot + 1) / 2 - baseline) / size;
  // The DOM glyph span is line-box centered (line-height = cell height), so its
  // baseline sits at `mid + (ascent - descent)/2`. The shift that moves the cap
  // ink center onto the seam works out to `(descent - ascent)/2 - capCenter`,
  // independent of the cell height. Use the font's own metrics for ascent and
  // descent — these match the box CSS lays the line out in.
  const m = ctx.measureText("H");
  const ascent = m.fontBoundingBoxAscent || size * 0.9;
  const descent = m.fontBoundingBoxDescent || size * 0.21;
  const domShiftEm = (descent - ascent) / (2 * size) - capCenter;

  const result: GlyphCentering = { capCenter, domShiftEm };
  cache.set(key, result);
  return result;
}

/** Canvas/WebGL: the alphabetic baseline y that centers the cap ink on `mid`. */
export function capBaselineY(mid: number, fontPx: number, fontWeight: string, fontFamily: string): number {
  return mid - glyphCentering(fontWeight, fontFamily, fontPx).capCenter * fontPx;
}

import { execSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

// Every renderer must center a capital's ink on the seam, in every engine. We
// screenshot the rendered cell (retina), then measure the vertical offset
// between the glyph ink-box center and the center gap with ImageMagick.
//
// Two assertions per (engine, seam): every renderer is centered within
// CENTER_TOLERANCE of the seam, and all renderers agree within SPREAD_TOLERANCE.

const RENDERERS = ["dom", "dom-batched", "dom-fold", "canvas", "webgl"] as const;
const SEAMS = [2, 1] as const;
const CENTER_TOLERANCE = 3.0; // CSS px: glyph center vs seam
const SPREAD_TOLERANCE = 2.5; // CSS px: max disagreement between renderers

const tmp = mkdtempSync(join(tmpdir(), "rsf-pw-"));

// Measure the "H" crossbar center against the seam, in CSS px, from a screenshot
// of the cell element. "Centered on the seam" means the crossbar (the glyph's
// optical center) sits on the gap — so we measure the crossbar, not the ink box.
//
// The seam is the cell's exact vertical middle by construction, and the
// screenshot is the cell, so the seam is the image's vertical center (robust
// across themes and 1- vs 2-line gaps). The crossbar is the white run on the
// cell's center column, where the two stems are absent and only the bar shows.
function measure(file: string): { glyph: number | null; seam: number; dpr: number } {
  const W = +execSync(`identify -format %w "${file}"`).toString();
  const H = +execSync(`identify -format %h "${file}"`).toString();
  const dpr = 2;
  const seam = H / 2 / dpr;
  const cx = Math.round(W / 2);
  const txt = execSync(`convert "${file}" -colorspace Gray -crop 1x${H}+${cx}+0 +repage txt:-`).toString();
  const rows: { row: number; g: number }[] = [];
  for (const l of txt.split("\n")) { const m = l.match(/^\d+,(\d+):.*?#([0-9A-Fa-f]{2})/); if (m) rows.push({ row: +m[1]!, g: parseInt(m[2]!, 16) }); }
  // The crossbar is the white run on the center column. The seam line draws over
  // it and splits it in two, so merge runs separated by a thin (<= 8px) gap,
  // then take the merged run spanning the center as the crossbar.
  const whiteRows = rows.filter((r) => r.g > 140).map((r) => r.row).sort((a, b) => a - b);
  let glyph: number | null = null;
  if (whiteRows.length) {
    const GAP = 8;
    const runs: Array<[number, number]> = [];
    for (const row of whiteRows) {
      const last = runs[runs.length - 1];
      if (last && row - last[1] <= GAP) last[1] = row;
      else runs.push([row, row]);
    }
    const mid = H / 2;
    const bar = runs.reduce((a, b) => {
      const da = Math.min(Math.abs(a[0] - mid), Math.abs(a[1] - mid));
      const db = Math.min(Math.abs(b[0] - mid), Math.abs(b[1] - mid));
      return db < da ? b : a;
    });
    glyph = ((bar[0] + bar[1]) / 2) / dpr;
  }
  return { glyph, seam, dpr };
}

for (const s of SEAMS) {
  test(`renderers center the glyph on the seam (seamLines=${s})`, async ({ page }, testInfo) => {
    const offsets: Record<string, number> = {};
    for (const r of RENDERERS) {
      await page.goto(`/verify/probe.html?r=${r}&s=${s}`);
      const display = page.locator(".rsf-display");
      await display.waitFor({ state: "visible" });
      // Let the canvas/WebGL renderers paint (rAF-driven) and fonts settle.
      await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res(null)))));
      await page.waitForTimeout(150);
      const file = join(tmp, `${testInfo.project.name}_${r}_${s}.png`);
      await display.screenshot({ path: file });
      const { glyph, seam } = measure(file);
      expect(glyph, `${r}: glyph not found`).not.toBeNull();
      offsets[r] = +(glyph! - seam).toFixed(2);
    }
    const vals = Object.values(offsets);
    const spread = Math.max(...vals) - Math.min(...vals);
    console.log(`[${testInfo.project.name}] s=${s} offsets: `
      + RENDERERS.map((r) => `${r}=${offsets[r]}`).join("  ") + `  spread=${spread.toFixed(2)}`);
    for (const r of RENDERERS) {
      expect(Math.abs(offsets[r]!), `${r} glyph off the seam by ${offsets[r]}px`).toBeLessThanOrEqual(CENTER_TOLERANCE);
    }
    expect(spread, `renderers disagree by ${spread.toFixed(2)}px`).toBeLessThanOrEqual(SPREAD_TOLERANCE);
  });
}

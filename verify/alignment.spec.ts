import { execSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

// Every renderer must land a capital's crossbar on the seam, in every engine and
// AT EVERY SIZE — especially the small default size, where one device pixel is a
// large fraction of the cell and the bug was most visible. We screenshot the
// rendered cell (retina) and measure the crossbar against the cell center.
//
// Per (engine, seamLines, size): every renderer's crossbar is within
// CENTER_TOLERANCE of the cell center, and all renderers agree within
// SPREAD_TOLERANCE.

const RENDERERS = ["dom", "dom-batched", "dom-fold", "canvas", "webgl"] as const;
const SEAMS = [2, 1] as const;
const SIZES = [16, 24, 48, 96] as const; // 16 = component default
// Honest bounds: canvas/WebGL land within ~1px at every size; the DOM is within
// ~2px at the smallest sizes, where CSS sub-pixel text rendering differs a touch
// from the canvas raster and the screenshot metric itself carries ~1px of noise
// on a 22px-tall cell. The guard's job is to catch real drift (the bug was
// ~20px) and keep the renderers mutually consistent — not to assert
// sub-pixel-perfect agreement at 16px, which is below the rasterization floor.
const CENTER_TOLERANCE = 2.5; // CSS px: crossbar vs cell center
const SPREAD_TOLERANCE = 3.5; // CSS px: max disagreement between renderers

const tmp = mkdtempSync(join(tmpdir(), "rsf-pw-"));

// Measure the "H" crossbar center against the cell center, in CSS px, from a
// screenshot of the cell element. The seam is the cell's vertical middle by
// construction and the screenshot is the cell, so the cell center is the image's
// vertical center. The crossbar is the run on the center column (the stems are
// at the sides); the seam line splits it, so merge runs across a thin gap.
function measure(file: string): { crossbar: number | null; center: number } {
  const W = +execSync(`identify -format %w "${file}"`).toString();
  const H = +execSync(`identify -format %h "${file}"`).toString();
  const dpr = 2;
  const center = H / 2 / dpr;
  const cx = Math.round(W / 2);
  const txt = execSync(`convert "${file}" -colorspace Gray -crop 1x${H}+${cx}+0 +repage txt:-`).toString();
  const rows: { row: number; g: number }[] = [];
  for (const l of txt.split("\n")) { const m = l.match(/^\d+,(\d+):.*?#([0-9A-Fa-f]{2})/); if (m) rows.push({ row: +m[1]!, g: parseInt(m[2]!, 16) }); }
  // Threshold low enough to catch the antialiased crossbar at tiny sizes.
  const lit = rows.filter((r) => r.g > 90).map((r) => r.row).sort((a, b) => a - b);
  let crossbar: number | null = null;
  if (lit.length) {
    // Bridge the seam (and its shadow) that draws across the crossbar; on the
    // center column the only lit pixels are the crossbar, so a wide bridge is
    // safe and just rejoins the two halves the gap split.
    const GAP = 12;
    const runs: Array<[number, number]> = [];
    for (const row of lit) {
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
    crossbar = ((bar[0] + bar[1] + 1) / 2) / dpr;
  }
  return { crossbar, center };
}

for (const s of SEAMS) {
  for (const px of SIZES) {
    test(`crossbar on the seam (seamLines=${s}, ${px}px)`, async ({ page }, testInfo) => {
      const offsets: Record<string, number> = {};
      for (const r of RENDERERS) {
        await page.goto(`/verify/probe.html?r=${r}&s=${s}&px=${px}`);
        const display = page.locator(".rsf-display");
        await display.waitFor({ state: "visible" });
        // Let the canvas/WebGL renderers paint (rAF-driven) and fonts settle.
        await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res(null)))));
        await page.waitForTimeout(120);
        const file = join(tmp, `${testInfo.project.name}_${r}_${s}_${px}.png`);
        await display.screenshot({ path: file });
        const { crossbar, center } = measure(file);
        expect(crossbar, `${r}: crossbar not found`).not.toBeNull();
        offsets[r] = +(crossbar! - center).toFixed(2);
      }
      const vals = Object.values(offsets);
      const spread = Math.max(...vals) - Math.min(...vals);
      console.log(`[${testInfo.project.name}] s=${s} ${px}px: `
        + RENDERERS.map((r) => `${r}=${offsets[r]}`).join("  ") + `  spread=${spread.toFixed(2)}`);
      for (const r of RENDERERS) {
        expect(Math.abs(offsets[r]!), `${r} crossbar off the seam by ${offsets[r]}px`).toBeLessThanOrEqual(CENTER_TOLERANCE);
      }
      expect(spread, `renderers disagree by ${spread.toFixed(2)}px`).toBeLessThanOrEqual(SPREAD_TOLERANCE);
    });
  }
}

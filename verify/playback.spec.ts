import { expect, test } from "@playwright/test";

for (const renderer of ["canvas", "webgl"]) {
  test(`${renderer}: moving a gap matches a fresh render with the same Unicode text`, async ({ page }) => {
    await page.goto(`/verify/playback.html?r=${renderer}`);
    const board = page.locator(".rsf-display");
    const calls = page.locator("output");
    await expect(calls).toHaveText("1");
    // The first roll must include at least the launch delay and one flip.
    expect(Number(await calls.getAttribute("data-first"))).toBeGreaterThanOrEqual(450);
    await expect(board).toHaveAttribute("aria-label", " 🚀B");
    const before = await board.screenshot();

    await page.getByText("Move gap").click();
    await expect(calls).toHaveText("2");
    await expect(board).toHaveAttribute("aria-label", "A🚀 ");
    const moved = await board.screenshot();
    expect(moved.equals(before)).toBe(false);

    await page.getByText("Mount static").click();
    await expect(calls).toHaveText("3");
    expect((await board.screenshot()).equals(moved)).toBe(true);
  });
}

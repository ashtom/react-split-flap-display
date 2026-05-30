import { defineConfig, devices } from "@playwright/test";

// Cross-engine alignment tests. Chromium, Firefox, and WebKit (Safari's engine)
// each render the probe and we assert every renderer centers the glyph on the
// seam within tolerance. deviceScaleFactor 2 mirrors a retina display.
export default defineConfig({
  testDir: "./verify",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:5191",
    deviceScaleFactor: 2,
    viewport: { width: 820, height: 900 },
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], deviceScaleFactor: 2, viewport: { width: 820, height: 900 } } },
    { name: "firefox", use: { ...devices["Desktop Firefox"], deviceScaleFactor: 2, viewport: { width: 820, height: 900 } } },
    { name: "webkit", use: { ...devices["Desktop Safari"], deviceScaleFactor: 2, viewport: { width: 820, height: 900 } } },
  ],
  webServer: {
    command: "npx vite --port 5191 --host 127.0.0.1",
    url: "http://127.0.0.1:5191/verify/probe.html?r=dom&s=2",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});

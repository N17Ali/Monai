import { defineConfig, devices } from "@playwright/test";

const port = process.env.MONAI_E2E_PORT ?? "4173";
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.pw.ts",
  timeout: 20_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  webServer: process.env.MONAI_E2E_EXTERNAL_SERVER === "true" ? undefined : {
    command: `bun run dev -- --port ${port}`,
    env: { IOS_SHORTCUT_CAPTURE: "true" },
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["iPhone 13"] } },
  ],
});

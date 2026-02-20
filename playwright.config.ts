import path from "node:path";
import { config as loadEnv } from "dotenv";
import { defineConfig } from "@playwright/test";

loadEnv({ path: path.resolve(process.cwd(), ".env.local") });

const baseURL =
  process.env.E2E_BASE_URL ??
  process.env.NEXT_PUBLIC_APP_URL ??
  "http://127.0.0.1:3000";

const skipWebServer = process.env.E2E_SKIP_WEBSERVER === "true";
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    video: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: skipWebServer
    ? undefined
    : {
        command: process.env.E2E_WEBSERVER_COMMAND ?? "npm run dev",
        url: baseURL,
        timeout: 240_000,
        reuseExistingServer: !isCI,
      },
});


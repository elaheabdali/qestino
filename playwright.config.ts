import { defineConfig, devices } from "@playwright/test";
import { BASE_URL, PORT } from "./e2e/constants";

/**
 * E2E suite: runs against the PRODUCTION build (`next start`) in
 * MEMORY mode (empty DATABASE_URL) with demo OTP and the mock payment
 * provider, so the whole journey — OTP login, credit wizard, admin
 * approval, wallet top-up, BNPL purchase, installment payment — runs
 * offline and deterministically. One worker: the specs share one
 * in-memory store on purpose (the journey is a single story).
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    colorScheme: "light",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /.*\.setup\.ts/ },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
    },
  ],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 420_000,
    env: {
      DATABASE_URL: "",
      DEMO_OTP: "true",
      NEXT_PUBLIC_DEMO_OTP: "true",
      AUTH_SECRET: "e2e-only-secret-not-for-production",
      PAYMENT_PROVIDER: "mock",
    },
  },
});

import { defineConfig, devices } from '@playwright/test';

// Allows constrained environments to point at a preinstalled Chromium binary.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

// CI always starts its own server so the test never reuses a stale one.
const isCI = process.env.CI === 'true' || process.env.CI === '1';

// Coopbook is plain static files, so Vite's server (used by the app tests)
// cannot serve it; this config runs it on its own port with its own tests.
export default defineConfig({
  testDir: './tests/browser-coopbook',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4174',
    trace: 'retain-on-failure',
    launchOptions: executablePath ? { executablePath } : undefined,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'node scripts/serve-coopbook.mjs 4174',
    url: 'http://127.0.0.1:4174',
    reuseExistingServer: !isCI,
    timeout: 30_000,
  },
});

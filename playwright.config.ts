import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests of the user journeys, one video per test.
 * Run them with `npm run test:e2e`: scripts/e2e.sh starts a throwaway stack on port 3100 first.
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e-results/output',
  // One server, one shared state (rules, devices, password): tests run one after the other.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    ['json', { outputFile: './e2e-results/report.json' }],
  ],
  use: {
    baseURL: 'http://127.0.0.1:3100',
    viewport: { width: 1280, height: 800 },
    video: { mode: 'on', size: { width: 1280, height: 800 } },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // First run of the wizard: sets the admin password and saves a signed-in session.
    { name: 'setup', testMatch: /setup\.spec\.ts/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    {
      name: 'journeys',
      testIgnore: /setup\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, storageState: './e2e-results/admin.json' },
    },
  ],
})

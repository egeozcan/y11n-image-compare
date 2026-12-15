import { defineConfig, devices, type Project } from '@playwright/test';

// `pnpm test:e2e:cross` (Y11N_CROSS_ENGINE=1): Firefox and WebKit run the panel, keyboard, axe and
// budget specs (never the Chromium-only layout sweeps). `pnpm test:e2e:smoke` (Y11N_SMOKE_ENGINES=1):
// a non-blocking smoke of the existing component and feature specs, compared against the failure
// list recorded on the base commit by scripts/smoke-diff.mjs. Plain `pnpm test:e2e` is Chromium only.
const CROSS_ENGINE_SPECS = [
  '**/layout-keyboard.spec.ts',
  '**/layout-axe.spec.ts',
  '**/layout-budget.spec.ts',
  '**/panels.spec.ts',
  '**/panels-commit.spec.ts',
  '**/engine-probe.spec.ts',
  '**/layout-breakpoint-focus.spec.ts',
];
const SMOKE_SPECS = ['**/component.spec.ts', '**/features.spec.ts'];

const extraProjects: Project[] = [
  ...(process.env['Y11N_CROSS_ENGINE'] === '1'
    ? [
        { name: 'firefox', testMatch: CROSS_ENGINE_SPECS, use: { ...devices['Desktop Firefox'] } },
        { name: 'webkit', testMatch: CROSS_ENGINE_SPECS, use: { ...devices['Desktop Safari'] } },
      ]
    : []),
  ...(process.env['Y11N_SMOKE_ENGINES'] === '1'
    ? [
        { name: 'smoke-firefox', testMatch: SMOKE_SPECS, use: { ...devices['Desktop Firefox'] } },
        { name: 'smoke-webkit', testMatch: SMOKE_SPECS, use: { ...devices['Desktop Safari'] } },
      ]
    : []),
];

export default defineConfig({
  testDir: './tests/e2e',
  // Run from their own configs: the leak check needs --expose-gc, the dist protocol check a build
  testIgnore: ['**/leak.spec.ts', '**/dist-protocol.spec.ts'],
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: 0,
  workers: 2,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    ...extraProjects,
  ],
  webServer: {
    command: 'pnpm vite --port 4173 --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env['CI'],
    timeout: 30000,
  },
});

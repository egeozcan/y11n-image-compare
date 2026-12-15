import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/** The dist protocol check (`tests/e2e/dist-protocol.spec.ts`): run after `pnpm build` by `pnpm test:e2e:dist` */
export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: '**/dist-protocol.spec.ts',
  use: { ...base.use, baseURL: 'http://127.0.0.1:4174' },
  projects: [{ name: 'chromium-dist', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'pnpm vite --port 4174 --host 127.0.0.1 --strictPort',
    url: 'http://127.0.0.1:4174',
    reuseExistingServer: false,
    timeout: 30000,
  },
});

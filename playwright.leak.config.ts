import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/** The leak check (`tests/e2e/leak.spec.ts`): Chromium with `gc()` exposed */
export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: '**/leak.spec.ts',
  projects: [
    {
      name: 'chromium-leak',
      // No trace: its DOM snapshotter would keep references to the nodes under test
      use: { ...devices['Desktop Chrome'], trace: 'off', launchOptions: { args: ['--js-flags=--expose-gc'] } },
    },
  ],
});

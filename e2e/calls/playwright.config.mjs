import { defineConfig } from '@playwright/test';

// One scenario, many browsers: everything runs serially in one worker.
export default defineConfig({
  testDir: '.',
  testMatch: 'calls.spec.mjs',
  timeout: 240_000,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  outputDir: 'test-results',
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
});

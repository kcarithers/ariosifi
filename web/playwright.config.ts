import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/browser',
  timeout: 180_000,
  use: {
    baseURL: 'http://localhost:4173',
    // Installed Chrome by default; set PW_CHROMIUM to a Chromium binary where Chrome isn't installed.
    ...(process.env.PW_CHROMIUM ? {} : { channel: 'chrome' }),
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'], executablePath: process.env.PW_CHROMIUM || undefined },
  },
  webServer: { command: 'npm run build && npm run preview', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 120_000 },
});

import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser',
  use: { baseURL: 'http://127.0.0.1:8090', headless: true },
  webServer: process.env.CI ? undefined : { command: 'npm start', url: 'http://127.0.0.1:8090', reuseExistingServer: true },
  reporter: 'list',
});

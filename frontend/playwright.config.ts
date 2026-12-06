import { defineConfig, devices } from '@playwright/test'

import { API_ENV, API_PORT, BASE_URL, WEB_PORT } from './e2e/env.ts'

// Önkoşul: `npm run test:e2e` önce test-db'yi sıfırlar (e2e/scripts/db-reset.mjs).
// API ve vite geliştirme sunucusu geliştirme portlarından (8080/5173) ayrı portlarda açılır;
// böylece çalışan bir geliştirme sunucusu yanlışlıkla yeniden kullanılmaz.
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'go run ./cmd/api',
      cwd: '../backend',
      url: `http://127.0.0.1:${API_PORT}/health`,
      env: API_ENV,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      // --bypass-lock: geliştirme sunucusu (5173) açıkken de ayrı portta çalışır.
      command: `npx vite --host 127.0.0.1 --port ${WEB_PORT} --strictPort --bypass-lock`,
      url: BASE_URL,
      env: { API_PORT },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
})

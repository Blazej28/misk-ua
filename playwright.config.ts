import { defineConfig, devices } from '@playwright/test'

/**
 * Testy e2e (przegląd architektury, etap 3): prawdziwa aplikacja (next start) na pustej bazie testowej
 * z kopią schematu, PostgREST i proxy udającym Supabase (e2e/proxy.mjs). Uruchamia je workflow „Testy e2e”;
 * lokalnie: .github/scripts/e2e.sh (opis w e2e/README.md).
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'e2e-raport' }]],
  use: {
    baseURL,
    // UA: testy ekranów czytają napisy źródłowe (polskie); ukraińskich pilnuje mova-uk.spec.ts
    storageState: {
      cookies: [],
      origins: [{ origin: new URL(baseURL).origin, localStorage: [{ name: 'msk-lang', value: 'pl' }] }],
    },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'pl-PL',
    timezoneId: 'Europe/Warsaw',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})

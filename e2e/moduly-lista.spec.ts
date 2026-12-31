import { expect, test } from '@playwright/test'

// Lista modułów w Ustawieniach programu i włączanie modułu od razu w okienku „Moduł jest wyłączony”.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

test.use({ viewport: { width: 1300, height: 1000 } })

test('moduły: wyszukiwarka, zakładki i włączenie z okienka', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-wlasciciel', 'e2e'))
  const headers = { origin: ORIGIN }
  const login = await page.request.post('/api/auth/login', {
    data: { email: 'wlasciciel@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
    headers,
  })
  expect(login.status()).toBe(200)
  const consent = await (await page.request.get('/api/privacy-consent')).json()
  if (!consent.accepted)
    await page.request.post('/api/privacy-consent', { data: { version: consent.version }, headers })
  // Modułu „Niezgodności i reklamacje” nie używa żaden inny test, więc testy równoległe sobie nie przeszkadzają
  const off = await page.request.put('/api/company-modules', {
    data: { companyId: 'e2e-firma', modules: { nonconformities: false } },
    headers,
  })
  expect(off.ok(), await off.text()).toBe(true)

  // Link do wyłączonego modułu: jedno kliknięcie włącza go i zostajemy na tym samym ekranie
  await page.goto('/produkcja/niezgodnosci')
  await expect(page.getByText('Moduł „Niezgodności i reklamacje” jest wyłączony')).toBeVisible()
  await page.getByRole('button', { name: 'Włącz moduł' }).click()
  await expect(page.getByText('Moduł „Niezgodności i reklamacje” jest wyłączony')).toBeHidden()
  await expect(page).toHaveURL(/\/produkcja\/niezgodnosci/)
  const now = await (await page.request.get('/api/company-modules?companyId=e2e-firma')).json()
  expect(now.modules.nonconformities).toBe(true)

  await page.goto('/settings/program')
  const box = page.locator('#moduly')
  await expect(box.getByRole('heading', { name: 'Wszystkie moduły' })).toBeVisible()
  await box.getByRole('button', { name: 'Kadry', exact: true }).click()
  await expect(box.getByText('Kadry i płace', { exact: true })).toBeVisible()
  await expect(box.getByText('Niezgodności i reklamacje', { exact: true })).toBeHidden()
  // Szukanie działa we wszystkich modułach, niezależnie od zakładki
  await box.getByLabel('Szukaj modułu').fill('niezgodn')
  await expect(box.getByRole('heading', { name: 'Wyniki szukania' })).toBeVisible()
  await expect(box.getByRole('switch', { name: 'Niezgodności i reklamacje' })).toBeChecked()
})

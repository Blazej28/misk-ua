import { expect, test } from '@playwright/test'

// Karnety na prawdziwej bazie: rodzaj, sprzedaż, wejścia do wyczerpania, pomyłka i faktura.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

test.use({ viewport: { width: 1300, height: 1000 } })

test('karnety: od rodzaju do ostatniego wejścia i faktury', async ({ page }) => {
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
  const on = await page.request.put('/api/company-modules', {
    data: { companyId: 'e2e-firma', modules: { passes: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)

  const stamp = Date.now()
  const type = `Zajęcia ${stamp}`
  const who = `Klient ${stamp}`
  await page.goto('/karnety')
  await page.getByRole('button', { name: 'Rodzaje karnetów' }).click()
  await page.getByRole('button', { name: 'Nowy rodzaj' }).click()
  await page.getByLabel('Nazwa karnetu').fill(type)
  await page.getByLabel('Liczba wejść lub zabiegów').fill('2')
  await page.getByLabel('Ważność w dniach').fill('30')
  await page.getByLabel('Cena brutto').fill('108')
  await page.getByLabel('Stawka VAT').selectOption('20')
  await page.getByRole('button', { name: 'Zapisz rodzaj' }).click()
  await expect(page.getByRole('row').filter({ hasText: type })).toContainText('wejść: 2, ważny dni: 30')

  await page.getByRole('button', { name: 'Karnety klientów' }).click()
  await page.getByRole('button', { name: 'Sprzedaj karnet' }).click()
  await page.getByLabel('Rodzaj karnetu').selectOption({ label: type })
  await page.getByLabel(/Zapłacono dnia/).fill('')
  await page.getByLabel('Imię i nazwisko albo firma').fill(who)
  await page.getByRole('button', { name: 'Zapisz sprzedaż karnetu' }).click()
  const card = page.getByTestId('karnet').filter({ hasText: who })
  await expect(card).toContainText('2 z 2')
  await expect(card).toContainText('do zapłaty 108,00 грн')

  await card.getByRole('button', { name: 'Zapisz wejście' }).click()
  await expect(card).toContainText('1 z 2')
  await card.getByRole('button', { name: 'Szczegóły' }).click()
  await card.getByLabel('Ile wejść').fill('2')
  await card.getByRole('button', { name: 'Dodaj wejście' }).click()
  await expect(page.getByText('Na karnecie zostało tylko: 1.')).toBeVisible()
  await card.getByRole('button', { name: 'Zapisz wejście' }).click()
  // Wykorzystany karnet znika z listy aktywnych
  await expect(card).toHaveCount(0)
  await page.getByLabel('Które karnety').selectOption('all')
  await expect(card).toContainText('Wykorzystany')
  await card
    .getByRole('button', { name: /Usuń wejście z/ })
    .first()
    .click()
  await expect(card).toContainText('1 z 2')

  await card.getByRole('link', { name: 'Wystaw fakturę' }).click()
  await page.waitForURL(/modul=karnety/)
  await expect(page.locator(`input[value="${who}"]`).first()).toBeVisible()
  await expect(page.locator(`input[value="${type}"], textarea:has-text("${type}")`).first()).toBeVisible()
})

import { expect, test } from '@playwright/test'

// Najem lokali na prawdziwej bazie: lokal, umowa, odczyt licznika, faktura, następny miesiąc.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

test.use({ viewport: { width: 1300, height: 1000 } })

test('najem: od lokalu do faktury z mediami', async ({ page }) => {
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
    data: { companyId: 'e2e-firma', modules: { rentals: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)

  const stamp = Date.now()
  const place = `Biuro ${stamp}`
  const tenant = `Najemca ${stamp}`
  await page.goto('/najem')
  await page.getByRole('button', { name: 'Lokale', exact: true }).click()
  await page.getByRole('button', { name: 'Dodaj lokal' }).click()
  await page.getByLabel('Nazwa lokalu').fill(place)
  await page.getByRole('button', { name: 'Zapisz lokal' }).click()
  await expect(page.getByRole('cell', { name: place }).first()).toBeVisible()

  await page.getByRole('button', { name: 'Najemcy i umowy' }).click()
  await page.getByRole('button', { name: 'Nowa umowa' }).click()
  await page.getByLabel('Lokal', { exact: true }).selectOption({ label: place })
  await page.getByLabel('Najem od').fill('2026-01-01')
  await page.getByLabel('Czynsz za miesiąc').fill('2 500,00')
  await page.getByLabel('Imię i nazwisko albo firma').fill(tenant)
  await page.getByRole('button', { name: 'Zapisz umowę' }).click()
  await expect(page.getByRole('cell', { name: tenant }).first()).toBeVisible()

  await page.getByRole('button', { name: 'Rozliczenie miesiąca' }).click()
  const card = page.locator('[data-slot="card"]').filter({ hasText: tenant })
  await expect(card.getByText('3000,00 грн').or(card.getByText('3 000,00 грн')).first()).toBeVisible()
  await card.getByRole('button', { name: 'Media i pozycje' }).click()
  await page.getByLabel('Dodaj media').selectOption({ label: 'Prąd z licznika' })
  await page.getByLabel('Licznik od').fill('1000')
  await page.getByLabel('Licznik do').fill('1100')
  await page.getByLabel('Cena za kWh').fill('0,8512')
  await expect(page.getByText('85,12 грн').first()).toBeVisible()
  await page.getByRole('button', { name: 'Zapisz rozliczenie' }).click()
  await expect(page.getByText('Zapisano rozliczenie.')).toBeVisible()

  // Następny miesiąc: licznik zaczyna od poprzedniego odczytu
  await page.getByRole('button', { name: 'Następny miesiąc' }).click()
  await expect(card.getByText(/Prąd: brak odczytu/)).toBeVisible()
  await card.getByRole('button', { name: 'Media i pozycje' }).click()
  await expect(page.getByLabel('Licznik od')).toHaveValue('1100')
  await page.getByRole('button', { name: 'Poprzedni miesiąc' }).click()

  await card.getByRole('button', { name: 'Wystaw fakturę' }).click()
  await expect(page).toHaveURL(/invoices\/new\?modul=najem/)
  await expect(
    page.locator(`input[value*="Czynsz najmu: ${place}"], textarea:has-text("${place}")`).first(),
  ).toBeVisible()
})

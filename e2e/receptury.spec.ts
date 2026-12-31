import { expect, test } from '@playwright/test'

// Receptury na prawdziwej bazie: półprodukt, danie z food cost, sprzedaż dnia i jej cofnięcie.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

test.use({ viewport: { width: 1300, height: 1000 } })

test('receptury: od półproduktu do sprzedaży dnia', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-wlasciciel', 'e2e'))
  page.on('dialog', d => void d.accept())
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
    data: { companyId: 'e2e-firma', modules: { recipes: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)

  const stamp = Date.now()
  const sauce = `Sos ${stamp}`
  const dish = `Pierogi ${stamp}`
  await page.goto('/receptury')
  await page.getByRole('button', { name: 'Nowa receptura' }).click()
  await page.getByLabel('Nazwa dania').fill(sauce)
  await page.getByLabel('Ile wychodzi z receptury').fill('2')
  await page.getByLabel('Jednostka receptury').selectOption('l')
  await page.getByRole('button', { name: 'Dodaj składnik z ceną' }).click()
  await page.getByLabel('Składnik', { exact: true }).fill('Śmietana')
  await page.getByLabel('Ilość', { exact: true }).fill('2000')
  await page.getByLabel('Jednostka: Śmietana').selectOption('ml')
  await page.getByLabel('Cena netto: Śmietana').fill('12')
  await page.getByLabel('Cena za jednostkę: Śmietana').selectOption('l')
  await page.getByRole('button', { name: 'Zapisz recepturę' }).click()
  await expect(page.getByText('Zapisano recepturę.').first()).toBeVisible()

  // Danie: 0,5 l sosu na 2 porcje = 3 грн za porcję, cena 12,00 brutto = 10 netto, food cost 30%
  await page.getByRole('button', { name: 'Nowa receptura' }).click()
  await page.getByLabel('Nazwa dania').fill(dish)
  await page.getByLabel('Ile wychodzi z receptury').fill('2')
  await page.getByLabel(/Cena brutto za/).fill('12,00')
  await page.getByLabel('Dodaj półprodukt').selectOption({ label: sauce })
  await page.getByLabel('Ilość', { exact: true }).fill('0,5')
  await expect(page.getByText('Food cost: 30%')).toBeVisible()
  await page.getByRole('button', { name: 'Zapisz recepturę' }).click()
  await expect(page.getByRole('row').filter({ hasText: dish }).getByText('30%')).toBeVisible()

  await page.getByRole('button', { name: 'Sprzedaż i zużycie' }).click()
  await page.getByLabel(dish).fill('10')
  await page.getByRole('button', { name: 'Zapisz sprzedaż' }).click()
  const row = page.getByRole('row').filter({ hasText: `${dish} × 10` })
  await expect(row.getByText('100,00 грн')).toBeVisible()
  await row.getByRole('button', { name: 'Cofnij' }).click()
  await expect(row).toHaveCount(0)
})

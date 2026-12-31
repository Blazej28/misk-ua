import { expect, test } from '@playwright/test'

// Jedna faktura za kilka aut: podział po numerze rejestracyjnym, reszta w grupie; rejestr VAT, KPiR i Pojazdy liczą części.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const FIRMA = 'e2e-paliwo-firma'
const ID = (n: number) => `00000000-0000-4000-8000-000000000fa${n}`

test.use({ viewport: { width: 1300, height: 1000 } })

test('podział faktury na auta: podpowiedź, zapis, rejestr VAT, KPiR i rozliczenie w Pojazdach', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-paliwo-ksiegowa', 'e2e'))
  const headers = { origin: ORIGIN }
  const login = await page.request.post('/api/auth/login', {
    data: { email: 'paliwo@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
    headers,
  })
  expect(login.status()).toBe(200)
  const consent = await (await page.request.get('/api/privacy-consent')).json()
  if (!consent.accepted)
    await page.request.post('/api/privacy-consent', { data: { version: consent.version }, headers })
  const patch = (n: number, data: object) => page.request.patch(`/api/ksef/inbox/${ID(n)}`, { data, headers })
  const saved = async (n: number) => (await (await page.request.get(`/api/ksef/inbox/${ID(n)}`)).json()).invoice
  for (const n of [5, 6]) await patch(n, { booking: { type: 'none' }, vehicle_id: null })

  await page.goto('/client/vehicles')
  const card = page.locator('[data-car-settlement]')
  await card.getByLabel('Miesiąc rozliczenia aut').fill('2026-10')
  await card.getByRole('button', { name: 'Rozlicz faktury (2)' }).click()

  const row = page.locator(`[data-fuel-row="${ID(5)}"]`)
  const parts = page.locator(`[data-car-parts="${ID(5)}"] li`)
  await expect(parts).toHaveCount(4)
  await expect(parts.nth(0)).toContainText('WGR 5K21')
  await expect(parts.nth(0)).toContainText('100% VAT, 100% kosztu')
  await expect(parts.nth(1)).toContainText('WX 12345')
  await expect(parts.nth(1)).toContainText('50% VAT, 75% kosztu')
  await expect(parts.nth(2)).toContainText('Pozostałe auta')
  await expect(parts.nth(3)).toContainText('Inne niż auto')
  await expect(page.locator(`[data-fuel-row="${ID(6)}"]`)).toContainText('Opony')

  // Poprawka kwoty auta zmniejsza grupę, więc suma dalej się zgadza
  await row.getByRole('button', { name: 'Zmień podział' }).click()
  const net = row.getByLabel('Netto części 2 faktury PAL/E2E/ZBIORCZA')
  await net.fill('350')
  await net.press('Enter')
  await expect(row.getByLabel('Netto części 3 faktury PAL/E2E/ZBIORCZA')).toHaveValue('200')
  await expect(row).toContainText('Suma części zgadza się z fakturą.')
  if (process.env.E2E_ZRZUTY) await page.screenshot({ path: `${process.env.E2E_ZRZUTY}/podzial.png` })
  await row.getByLabel('Netto części 2 faktury PAL/E2E/ZBIORCZA').fill('300')
  await row.getByLabel('Netto części 2 faktury PAL/E2E/ZBIORCZA').press('Enter')
  await row.getByRole('button', { name: 'Gotowe' }).click()
  await row.getByLabel('Zaznacz PAL/E2E/ZBIORCZA').click()
  await page.getByRole('button', { name: 'Zaksięguj zaznaczone (1)' }).click()
  await expect(row).toContainText('Zaksięgowana z podziałem na auta')
  const inv = await saved(5)
  expect(inv).toMatchObject({ kpir_category: 'car_mixed', vat_deduction: '50', vehicle_id: null })
  expect(inv.car_split.map((p: { label: string; net: number; vat: number }) => [p.label, p.net, p.vat])).toEqual([
    ['WGR 5K21', 400, 92],
    ['WX 12345', 300, 69],
    ['Pozostałe auta', 250, 57.5],
    ['Inne niż auto', 50, 11.5],
  ])

  // Rejestr VAT: jeden wiersz, VAT 92 + 34,50 + 28,75 + 11,50
  const reg = await (
    await page.request.get(`/api/invoicing/jpk/register?company_id=${FIRMA}&year=2026&month=10`)
  ).json()
  const vatRow = (reg.purchases ?? reg.register?.purchases).find((r: { id: string }) => r.id === ID(5))
  expect(vatRow.k).toMatchObject({ K_42: 1000, K_43: 166.75 })
  // KPiR: 400 + 250,88 + 209,06 + 50
  const books = await (await page.request.get(`/api/ksiegi?company_id=${FIRMA}&year=2026`)).json()
  const entry = books.rows.find((r: { key: string }) => r.key === `ksefz:${ID(5)}`)
  expect(entry).toMatchObject({ k13: 909.94 })
  // Zamknięcie miesiąca: ten sam koszt i VAT
  const closing = await (await page.request.get(`/api/closing?company_id=${FIRMA}&month=2026-10`)).json()
  const item = closing.items.find((x: { key: string }) => x.key === `ksef:${ID(5)}`)
  expect(item).toMatchObject({ vat: -166.75, cost: 909.94 })

  await page.getByRole('button', { name: 'Zamknij' }).click()
  await expect(card.locator('[data-car-settlement-row="WGR 5K21"]')).toContainText('92,00')
  await expect(card.locator('[data-car-settlement-row="WX 12345"]')).toContainText('250,88')
  await expect(card.locator('[data-car-settlement-row="grupa"]')).toContainText('209,06')
  if (process.env.E2E_ZRZUTY) await page.screenshot({ path: `${process.env.E2E_ZRZUTY}/pojazdy.png`, fullPage: true })
  // Karta auta liczy tylko swoją część (brutto)
  const car = await (await page.request.get('/api/vehicles/00000000-0000-4000-8000-0000000000e2?year=2026')).json()
  expect(car.costs.lines.find((l: { id: string }) => l.id === ID(5)).amount).toBe(492)

  // Niezgodna suma i auto obcej firmy są odrzucane, a odksięgowanie usuwa podział
  const split = inv.car_split
  const bad = await patch(5, { booking: { type: 'cost', car_split: split.slice(1) } })
  expect(bad.status()).toBe(400)
  const foreign = split.map((p: object, i: number) => (i ? p : { ...p, vehicle_id: ID(9) }))
  expect((await patch(5, { booking: { type: 'cost', car_split: foreign } })).status()).toBe(400)
  expect((await patch(5, { vehicle_id: null })).status()).toBe(409)
  await patch(5, { booking: { type: 'cost', kpir_category: 'car_business' } })
  expect(await saved(5)).toMatchObject({ car_split: null, vat_deduction: '100' })
})

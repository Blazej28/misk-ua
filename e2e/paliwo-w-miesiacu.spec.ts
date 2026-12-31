import { expect, test } from '@playwright/test'

// „Paliwo w miesiącu”: rozpoznanie paliwa, 50% / 100% wg auta i zapis odliczenia.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const ID = (n: number) => `00000000-0000-4000-8000-000000000fa${n}`

test.use({ viewport: { width: 1300, height: 900 } })

test('paliwo w miesiącu: podpowiedź 50% i 100% i zaksięgowanie', async ({ page }) => {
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
  // Powtórka na tej samej bazie zaczyna od niezaksięgowanych
  for (const n of [1, 2, 3])
    await page.request.patch(`/api/ksef/inbox/${ID(n)}`, {
      data: { booking: { type: 'none' }, vehicle_id: null },
      headers,
    })

  await page.goto('/client/vehicles')
  const card = page.locator('[data-car-settlement]')
  await card.getByLabel('Miesiąc rozliczenia aut').fill('2026-09')
  await card.getByRole('button', { name: 'Rozlicz faktury (3)' }).click()
  const row = (n: number) => page.locator(`[data-fuel-row="${ID(n)}"]`)
  await expect(row(1)).toContainText('Benzyna 40,00 l')
  await expect(row(2)).toContainText('Diesel 60,00 l + AdBlue 10,00 l')
  await expect(row(3)).toContainText('LPG (gaz) 40,00 l')
  await expect(row(3)).toContainText('Nie wiadomo, do którego auta')
  await expect(page.locator('[data-fuel-row]')).toHaveCount(3)
  await expect(page.getByLabel('Odliczenie VAT do PAL/E2E/1')).toHaveValue('car_mixed')
  await expect(page.getByLabel('Odliczenie VAT do PAL/E2E/2')).toHaveValue('car_business')
  // 46 × 50% + 75,90 + 23 × 50%
  await expect(page.getByText('VAT do odliczenia: 110,40 грн z 144,90 грн')).toBeVisible()
  if (process.env.E2E_ZRZUTY) await page.screenshot({ path: `${process.env.E2E_ZRZUTY}/okno.png` })
  await page.getByRole('button', { name: 'Zaksięguj zaznaczone (2)' }).click()
  await expect(row(1)).toContainText('Zaksięgowana, VAT 50%')
  await expect(row(2)).toContainText('Zaksięgowana, VAT 100%')
  const saved = async (n: number) => (await (await page.request.get(`/api/ksef/inbox/${ID(n)}`)).json()).invoice
  expect(await saved(1)).toMatchObject({ kpir_category: 'car_mixed', vat_deduction: '50', booking_date: '2026-09-10' })
  expect(await saved(2)).toMatchObject({ kpir_category: 'car_business', vat_deduction: '100' })
  expect((await saved(3)).booking_type).toBe('none')
})

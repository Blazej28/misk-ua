import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { readPdfText } from '../lib/pdf/text'

// To, co nowy klient widzi pierwszego dnia: rejestracja z zajętym NIP, „Uzupełnię później”, demo i PDF faktury.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const SHOTS = process.env.E2E_ZRZUTY
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

async function login(page: Page) {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-wlasciciel', 'e2e'))
  const headers = { origin: ORIGIN }
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'wlasciciel@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
    headers,
  })
  expect(res.status()).toBe(200)
  const consent = await (await page.request.get('/api/privacy-consent')).json()
  if (!consent.accepted)
    await page.request.post('/api/privacy-consent', { data: { version: consent.version }, headers })
}

for (const adres of ['/register?formularz=pelny', '/register?formularz=prosty'])
  test(`Rejestracja (${adres}): NIP firmy z MiSK – informacja od razu, formularz zostaje`, async ({ page }) => {
    await page.goto(adres)
    const nip = page.locator('#nip')
    await nip.fill('41000473') // e2e-inna-firma z danych testowych
    await nip.blur()
    await expect(page.getByText('Компанія з цим кодом уже є в MiSK')).toBeVisible()
    await expect(nip).toHaveValue('41000473')
    await shot(page, adres.includes('prosty') ? 'nip-prosty' : 'nip-pelny')
  })

test('Pierwsze logowanie: „Uzupełnię później” bez pisania opisu', async ({ page }) => {
  await login(page)
  const row = {
    status: 'in_progress',
    required: true,
    company_confirmed_at: '2026-12-28T08:00:00Z',
    conversation: [],
    suggested_modules: null,
    interview: null,
  }
  await page.route('**/api/onboarding?*', r =>
    r.fulfill({ json: { ready: true, blocked: false, canComplete: true, row, company: null } }),
  )
  const sent: unknown[] = []
  await page.route('**/api/onboarding', r => {
    sent.push(r.request().postDataJSON())
    return r.fulfill({ json: { success: true, row: { ...row, required: false } } })
  })
  await page.goto('/onboarding')
  await page.getByRole('textbox', { name: 'Opis firmy' }).fill('Prowadzę wulkanizację w Radomiu.')
  await expect(page.getByRole('button', { name: 'Надіслати опис' })).toBeEnabled()
  await shot(page, 'opis')
  await page.getByRole('button', { name: 'Uzupełnię później' }).click()
  await expect.poll(() => sent).toContainEqual(expect.objectContaining({ action: 'later' }))
})

test('Demo: niski pasek na górze', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const res = await page.request.post('/api/demo/guest', { data: { kind: 'tov' } })
  expect(res.status()).toBe(200)

  const { version } = await (await page.request.get('/api/privacy-consent')).json()
  await page.request.post('/api/privacy-consent', { data: { version }, headers: { origin: ORIGIN } })
  const { user } = await (await page.request.get('/api/auth/session')).json()
  await page.addInitScript(id => localStorage.setItem(`misk-tour-welcome:${id}`, 'e2e'), user.id)
  await page.goto('/client')
  const bar = page.locator('div', { hasText: /^(Demo|Демо): / }).last()
  await expect(bar).toBeVisible()
  expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(72)
  await bar.getByRole('button', { name: 'Більше' }).click()
  await expect(page.getByRole('menuitem', { name: 'Почати спочатку' })).toBeVisible()
  await shot(page, 'demo-pasek')
})

test('PDF faktury: numer rachunku i kwotę da się skopiować', async ({ page }) => {
  await login(page)
  const acc = await page.request.post('/api/invoicing/bank-accounts', {
    headers: { origin: ORIGIN },
    data: { company_id: 'e2e-firma', account_number: 'UA213223130000026007233566001' },
  })
  expect(acc.status(), await acc.text()).toBe(200)
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })
  const res = await page.request.post('/api/invoicing/invoices', {
    headers: { origin: ORIGIN },
    data: {
      company_id: 'e2e-firma',
      issue_date: today,
      sale_date: today,
      currency: 'UAH',
      buyer_id_type: 'NONE',
      buyer_name: 'Zażółć Gęślą',
      payment_method: 'transfer',
      bank_account_id: (await acc.json()).account.id,
      items: [{ name: 'Usługa próbna', quantity: 1, unit_price: 1000, vat_rate: '20' }],
    },
  })
  expect(res.status(), await res.text()).toBeLessThan(300)
  const body = await res.json()
  await page.goto(`/invoices/sales/${body.id ?? body.invoice?.id}`)
  const download = page.waitForEvent('download')
  await page
    .getByRole('button', { name: /^(Pobierz )?PDF$/ })
    .first()
    .click()
  const path = await (await download).path()
  if (SHOTS) await (await download).saveAs(`${SHOTS}/faktura.pdf`)
  const { pages } = await readPdfText(readFileSync(path))
  const text = pages
    .flat()
    .map(i => i.s)
    .join(' ')
  expect(text).toContain('Zażółć Gęślą')
  expect(text).toContain('Usługa próbna')
  expect(text.replace(/\s/g, '')).toContain('1200,00')
  expect(text.replace(/\s/g, '')).toContain('UA213223130000026007233566001')
})

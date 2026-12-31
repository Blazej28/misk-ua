import { expect, test, type Page } from '@playwright/test'

// PRODUCT OMEGA 360, 3D na prawdziwej bazie: 500 + 20×10 + 1,75 h×120 + 1 h×80 = 990 netto, 198,00 VAT, 1188,00 brutto.
// Podgląd, szkic, ponowienie, wystawienie bez wysyłki, PDF, XML, księga i historia po zmianie cen.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const OFFICE = 'e2e-spec-biuro'
const CLIENT = 'e2e-spec-klient'
const URL_SPEC = `/biuro/faktury/specyfikacja?klient=${CLIENT}`

const [y, m] = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }).split('-').map(Number)
const month = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7)
const firstDay = `${y}-${String(m).padStart(2, '0')}-01`

const prices = (fee: number) => [
  { name: 'Obsługa księgowa za {okres}', quantity: 1, unit: 'mies.', unit_price: fee, vat_rate: '20' },
  { name: 'Dokumenty ponad pakiet', unit: 'szt.', unit_price: 10, vat_rate: '20', source: 'documents', included: 30 },
  { name: 'Dodatkowa praca', unit: 'godz.', unit_price: 120, vat_rate: '20', source: 'extra_time' },
  { name: 'Spotkania', unit: 'godz.', unit_price: 80, vat_rate: '20', source: 'meetings' },
]
async function call<T>(page: Page, method: 'get' | 'post' | 'put', url: string, data?: unknown): Promise<T> {
  const r = await page.request[method](url, { data, headers: { origin: ORIGIN } })
  expect(r.status(), `${method} ${url}: ${await r.text()}`).toBe(200)
  return r.json()
}

test('specyfikacja faktury biura od podglądu do księgi', async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-spec-osoba', 'e2e'))
  await call(page, 'post', '/api/auth/login', {
    email: 'specyfikacja@e2e.example.test',
    password: process.env.E2E_PASSWORD ?? '',
  })
  const consent = await call<{ accepted: boolean; version: string }>(page, 'get', '/api/privacy-consent')
  if (!consent.accepted) await page.request.post('/api/privacy-consent', { data: { version: consent.version } })

  const { schedule } = await call<{ schedule: { id: string } }>(page, 'post', '/api/invoicing/recurring/service', {
    seller_company_id: OFFICE,
    client_company_id: CLIENT,
    name: 'Obsługa księgowa',
    items: prices(500),
    frequency: 'monthly',
    interval_count: 1,
    next_run: firstDay,
    sale_date_mode: 'prev_month_end',
    payment_days: 14,
    auto_issue: false,
  })
  const service = schedule.id

  // Przełącznik u osoby z pilotażu; bez niego trasa jest zamknięta
  const api = `/api/office/invoicing/spec?office=${OFFICE}&client=${CLIENT}&month=${month}`
  expect((await page.request.get(api)).status()).toBe(403)
  await page.goto('/biuro/faktury')
  await page.getByRole('switch', { name: /Новий вигляд: специфікація рахунку/ }).click()
  await page.getByRole('link', { name: 'Specyfikacja', exact: true }).click()

  await expect(page.getByText(/1\s?188,00 грн/)).toBeVisible()
  await expect(page.getByText('990,00 грн', { exact: true })).toBeVisible()
  await expect(page.getByText('198,00 грн')).toBeVisible()
  await expect(page.getByText('Podgląd, bez faktury')).toBeVisible()
  await page.getByRole('button', { name: /Dodatkowa praca/ }).click()
  await expect(page.getByText(/Maria Biurowa · Rozmowa o leasingu/)).toBeVisible()
  await expect(page.getByText(/Razem 1 h 35 min, po zaokrągleniu w górę do 15 minut 1,75 godz\./)).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('specyfikacja.png'), fullPage: true })

  const preview = await call<{ hash: string }>(page, 'get', api)
  await page.getByRole('button', { name: 'Utwórz szkic faktury' }).click()
  await expect(page.getByRole('button', { name: 'Otwórz szkic' })).toBeVisible()

  // Ponowienie po utraconej odpowiedzi oddaje tę samą fakturę
  const saved = await call<{ invoice: { id: string } }>(page, 'get', api)
  const again = await call(page, 'post', '/api/office/invoicing/spec', {
    office: OFFICE,
    client: CLIENT,
    service,
    month,
    hash: preview.hash,
  })
  expect(again).toMatchObject({ invoiceId: saved.invoice.id, existing: true })
  const invoice = `/api/invoicing/invoices/${saved.invoice.id}`
  expect((await call<{ invoice: object }>(page, 'get', invoice)).invoice).toMatchObject({
    status: 'draft',
    number: null,
    ksef_number: null,
  })

  await call(page, 'post', `${invoice}/issue`)
  const { invoice: issued } = await call<{ invoice: Record<string, unknown> }>(page, 'get', invoice)
  expect(issued).toMatchObject({ status: 'issued', last_emailed_at: null })
  expect([issued.net_total, issued.vat_total, issued.gross_total].map(Number)).toEqual([990, 198, 1188])

  const book = await call(page, 'get', `/api/ksiegi?company_id=${OFFICE}&year=${month.slice(0, 4)}`)
  const inBook = JSON.stringify(book)
  expect(inBook).toContain(String(issued.number))

  // Zmiana cen nie rusza wystawionej specyfikacji
  await call(page, 'put', `/api/invoicing/recurring/service`, { id: service, items: prices(700) })
  await page.goto(`${URL_SPEC}&okres=${month}`)
  await expect(page.getByText(/^1\s?188,00 грн$/)).toBeVisible()
  await expect(page.getByText(String(issued.number)).first()).toBeVisible()
  await expect(page.getByText(/Wersja 2 z/)).toBeVisible()
  await expect(page.getByText(/niezapłacona/)).toBeVisible()
  expect(await call(page, 'get', api)).toMatchObject({
    origin: 'saved',
    replay_ok: true,
    invoice_differs: false,
    spec: { price: { version: 1 }, totals: { net: 990, gross: 1188 } },
  })

  // Telefon: nic nie wychodzi poza ekran
  await page.setViewportSize({ width: 360, height: 780 })
  await expect(page.getByRole('button', { name: 'Otwórz fakturę' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: test.info().outputPath('telefon.png'), fullPage: true })
  await page.setViewportSize({ width: 1280, height: 900 })

  await page.getByRole('button', { name: 'Otwórz fakturę' }).click()
  await expect(page.locator('.invoice-sheet').first()).toContainText(/1\s?188,00/)
  const download = page.waitForEvent('download')
  await page.goto(`/invoices/sales/${saved.invoice.id}?akcja=pdf`)
  await (await download).saveAs(test.info().outputPath('faktura.pdf'))
  expect(errors).toEqual([])
})

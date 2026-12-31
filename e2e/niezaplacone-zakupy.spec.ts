import { expect, test, type Page } from '@playwright/test'

// Zakupy → „Niezapłacone”: powrót z faktury w to samo miejsce listy, jedna płatność Rozetka za kilka faktur
// i „Zacznij od nowa” z cofnięciem. Dane: e2e/seed.mjs (firma „Agat e2e”).
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const headers = { origin: ORIGIN }
const COMPANY = 'e2e-zal-firma'
const LIST = '/invoices?tab=purchases&m=all&unpaid=1'
const day = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })

test.use({ viewport: { width: 1300, height: 900 } })

async function login(page: Page) {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-zal-osoba', 'e2e'))
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'zalegle@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
    headers,
  })
  expect(res.status(), await res.text()).toBe(200)
  const consent = await (await page.request.get('/api/privacy-consent')).json()
  if (!consent.accepted)
    await page.request.post('/api/privacy-consent', { data: { version: consent.version }, headers })
}

const unpaidCount = async (page: Page) => {
  const q = new URLSearchParams({ companyId: COMPANY, subjectType: 'Subject2', payment: 'unpaid', pageSize: '1' })
  return ((await (await page.request.get(`/api/ksef/invoices?${q}`)).json()).pagination?.totalCount as number) ?? -1
}

/** Położenie wiersza faktury na ekranie. */
const topOf = (page: Page, number: string) =>
  page
    .locator('[data-row-id]', { hasText: number })
    .first()
    .evaluate(el => Math.round(el.getBoundingClientRect().top))

test('powrót z faktury z dołu listy niezapłaconych wraca w to samo miejsce', async ({ page }) => {
  await login(page)
  await page.goto(LIST)
  const row = page.locator('[data-row-id]', { hasText: 'ZAL/080' }).first()
  await row.scrollIntoViewIfNeeded()
  const link = row.getByRole('link', { name: 'ZAL/080' })
  const before = await topOf(page, 'ZAL/080')

  for (const how of ['strzałka', 'przeglądarka'] as const) {
    await link.click()
    await page.waitForURL(/\/ksef\//)
    await expect(page.locator('main a:has(svg.lucide-arrow-left)').first()).toBeVisible()
    if (how === 'strzałka') await page.locator('main a:has(svg.lucide-arrow-left)').first().click()
    else await page.goBack()
    await page.waitForURL(/\/invoices\?/)
    await expect(row).toBeInViewport()
    // Pozycja zostaje także po doczytaniu kart nad listą
    await page.waitForTimeout(3000)
    expect(Math.abs((await topOf(page, 'ZAL/080')) - before), how).toBeLessThan(40)
  }
})

test('Panel klienta: po powrocie z faktury okno „Faktury do zapłaty” jest otwarte w tym samym miejscu', async ({
  page,
}) => {
  await login(page)
  await page.goto('/client')
  await page.getByRole('button', { name: /Faktury do zapłaty/ }).click()
  const row = page.getByRole('dialog').getByRole('button', { name: /ZAL\/080/ })
  await row.scrollIntoViewIfNeeded()
  const before = (await row.boundingBox())!.y
  await row.click()
  await page.waitForURL(/\/ksef\//)
  await page.locator('main a:has(svg.lucide-arrow-left)').first().click()
  await page.waitForURL(/\/client/)
  await expect(row).toBeInViewport()
  expect(Math.abs((await row.boundingBox())!.y - before)).toBeLessThan(40)
  // Zwykłe wejście na Panel klienta okna nie otwiera
  await page.goto('/client')
  await expect(page.getByRole('button', { name: /Faktury do zapłaty/ })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('jedna płatność Rozetka za cztery faktury: propozycja w Wyciągach i połączenie w Zakupach', async ({ page }) => {
  await login(page)
  const imp = await page.request.post('/api/invoicing/bank/import', {
    data: {
      company_id: COMPANY,
      file_name: 'wyciag-allegro-e2e.pdf',
      transactions: [
        {
          booking_date: day(-5),
          amount: -1000,
          currency: 'UAH',
          counterparty_name: 'Rozetka',
          title: 'Zakup BLIK rozetka.com.ua',
          counterparty_account: null,
          bank_ref: null,
        },
      ],
    },
    headers,
  })
  expect(imp.ok(), await imp.text()).toBe(true)
  const before = await unpaidCount(page)

  await page.goto('/invoices/bank')
  await expect(page.getByText('propozycja: jedna płatność, kilka faktur')).toBeVisible()
  await expect(page.getByRole('button', { name: /Połącz z fakturami: 4/ })).toBeVisible()

  await page.goto(LIST)
  await page.getByRole('button', { name: 'Sprawdź i połącz' }).click()
  await expect(page.getByRole('dialog').getByText(/ROZETKA\/[1-4]/)).toHaveCount(4)
  await page.getByRole('button', { name: 'Połącz zaznaczone (1)' }).click()
  await expect(page.getByText('Połączone płatności: 1.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sprawdź i połącz' })).toHaveCount(0)
  expect(await unpaidCount(page)).toBe(before - 4)
})

test('starsza płatność Rozetka z jednym możliwym zestawem faktur łączy się sama', async ({ page }) => {
  await login(page)
  const imp = await page.request.post('/api/invoicing/bank/import', {
    data: {
      company_id: COMPANY,
      file_name: 'wyciag-allegro-samo-e2e.pdf',
      transactions: [
        {
          booking_date: day(-30),
          amount: -1522.22,
          currency: 'UAH',
          counterparty_name: 'Rozetka',
          title: 'Zakup BLIK rozetka.com.ua samo',
          counterparty_account: null,
          bank_ref: null,
        },
      ],
    },
    headers,
  })
  expect(imp.ok(), await imp.text()).toBe(true)
  const before = await unpaidCount(page)
  // To samo robi co godzinę cron bank-rematch
  const r = await page.request.post('/api/invoicing/bank/rematch', { data: { company_id: COMPANY }, headers })
  expect(await r.json()).toMatchObject({ matched_purchases: 1, warnings: [] })
  expect(await unpaidCount(page)).toBe(before - 2)
})

for (const how of ['odświeżenie', 'powrót z innej witryny'] as const)
  test(`przewinięcie listy zostaje: ${how}`, async ({ page }) => {
    await login(page)
    await page.goto(LIST)
    const row = page.locator('[data-row-id]', { hasText: 'ZAL/040' }).first()
    await row.scrollIntoViewIfNeeded()
    await page.waitForTimeout(500)
    const before = await topOf(page, 'ZAL/040')
    if (how === 'odświeżenie') await page.reload()
    else {
      await page.goto('/robots.txt')
      await page.goBack()
    }
    await expect(row).toBeInViewport()
    await page.waitForTimeout(3000)
    expect(Math.abs((await topOf(page, 'ZAL/040')) - before)).toBeLessThan(40)
  })

test('„Zacznij od nowa”: zaległe faktury naraz jako zapłacone i cofnięcie', async ({ page }) => {
  await login(page)
  await page.goto(LIST)
  const before = await unpaidCount(page)
  await page.getByRole('button', { name: 'Zacznij od nowa…' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/Do oznaczenia jako zapłacone: 90/)).toBeVisible()
  expect(await unpaidCount(page)).toBe(before)
  await dialog.getByRole('button', { name: 'Oznacz jako zapłacone' }).click()
  await expect(page.getByText('Oznaczono jako zapłacone: 90')).toBeVisible()
  expect(await unpaidCount(page)).toBe(before - 90)

  await page.reload()
  await page.getByRole('button', { name: 'Zacznij od nowa…' }).click()
  await page.getByRole('button', { name: 'Cofnij tamtą zmianę' }).click()
  await expect(page.getByText('Cofnięto. Faktury znów mają stan sprzed zmiany.')).toBeVisible()
  expect(await unpaidCount(page)).toBe(before)
})

import { expect, test, type Page } from '@playwright/test'

// „To nie moja faktura” na prawdziwej bazie: pytanie po wczytaniu wyciągu, zgłoszenie właściciela, cofnięcie,
// potwierdzenie księgowej. Dane: e2e/seed.mjs (firma „Jaspis e2e”).
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const headers = { origin: ORIGIN }
const COMPANY = 'e2e-nm-firma'
const id = (n: number) => `00000000-0000-4000-8000-0000000000d${n}`
const day = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })

test.use({ viewport: { width: 1300, height: 900 } })

async function login(page: Page, who: 'wlasciciel' | 'ksiegowa') {
  await page.addInitScript(w => localStorage.setItem(`misk-tour-welcome:e2e-nm-${w}`, 'e2e'), who)
  const email = who === 'wlasciciel' ? 'niemoja@e2e.example.test' : 'niemoja-ksiegowa@e2e.example.test'
  const res = await page.request.post('/api/auth/login', {
    data: { email, password: process.env.E2E_PASSWORD ?? '' },
    headers,
  })
  expect(res.status(), await res.text()).toBe(200)
  const consent = await (await page.request.get('/api/privacy-consent')).json()
  if (!consent.accepted)
    await page.request.post('/api/privacy-consent', { data: { version: consent.version }, headers })
}

const status = async (page: Page, n: number) => {
  const r = await (await page.request.get(`/api/ksef/inbox?company_id=${COMPANY}&subject=Subject2&limit=50`)).json()
  const inv = (r.invoices as Record<string, unknown>[]).find(i => i.id === id(n))
  return inv ? `${inv.review_status}/${inv.booking_type}` : 'brak'
}

test('zapłata spoza konta firmy: program pyta, właściciel zgłasza prywatny zakup', async ({ page }) => {
  await login(page, 'wlasciciel')
  // Wyciąg obejmuje dzień zakupu, ale płatności 123 грн na nim nie ma
  const tx = { currency: 'UAH', counterparty_name: 'Sklep e2e', counterparty_account: null, bank_ref: null }
  const imp = await page.request.post('/api/invoicing/bank/import', {
    data: {
      company_id: COMPANY,
      file_name: 'wyciag-e2e.pdf',
      transactions: [
        { ...tx, booking_date: day(-15), amount: -11.11, title: 'Zakup A' },
        { ...tx, booking_date: day(-1), amount: -22.22, title: 'Zakup B' },
      ],
    },
    headers,
  })
  expect(imp.ok(), await imp.text()).toBe(true)

  await page.goto('/client/potrzebujemy')
  await expect(page.getByText(/Czy to zakup firmy\? \(1\)/)).toBeVisible()
  await expect(page.getByText('BILET/E2E/1')).toBeVisible()
  await page.getByRole('button', { name: 'To nie moja faktura' }).click()
  await expect(page.getByRole('radio', { name: /Моя приватна покупка/ })).toBeChecked()
  await page.getByLabel(/Opis dla księgowej/).fill('Bilet na prywatny wyjazd')
  await page.getByRole('button', { name: 'Zgłoś', exact: true }).click()
  await expect(page.getByText(/Czy to zakup firmy\? \(/)).toHaveCount(0)
  expect(await status(page, 1)).toBe('rejected/none')

  await page.goto(`/ksef/${id(1)}`)
  await expect(page.getByText('Zgłoszona: to nie nasza faktura')).toBeVisible()
  await expect(page.getByText('Czeka na potwierdzenie księgowej.')).toBeVisible()
  await page.getByText('Pokaż gotowe pismo').click()
  await expect(page.getByText(/коригування до нуля/).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Potwierdź: to nie faktura firmy' })).toHaveCount(0)
})

test('zgłoszenie z karty faktury i „To jednak nasza faktura”', async ({ page }) => {
  await login(page, 'wlasciciel')
  await page.goto(`/ksef/${id(2)}`)
  await page.getByRole('button', { name: 'To nie moja faktura' }).click()
  await page.getByRole('radio', { name: /Підозра на шахрайство/ }).check()
  await page.getByRole('button', { name: 'Zgłoś', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Повідомте про шахрайство' })).toBeVisible()
  expect(await status(page, 2)).toBe('rejected/none')
  await page.getByRole('button', { name: 'To jednak nasza faktura' }).click()
  await expect(page.getByRole('button', { name: 'To nie moja faktura' })).toBeVisible()
  expect(await status(page, 2)).toBe('new/none')
})

test('zaksięgowana faktura zostaje w kosztach, dopóki księgowa nie potwierdzi', async ({ page, browser }) => {
  await login(page, 'wlasciciel')
  await page.goto(`/ksef/${id(3)}`)
  await page.getByRole('button', { name: 'To nie moja faktura' }).click()
  await page.getByRole('radio', { name: /Помилка продавця/ }).check()
  await page.getByRole('button', { name: 'Zgłoś', exact: true }).click()
  await expect(page.getByText(/Czeka na decyzję księgowej/)).toBeVisible()
  expect(await status(page, 3)).toBe('to_clarify/cost')

  const ctx = await browser.newContext({ baseURL: ORIGIN, viewport: { width: 1300, height: 900 } })
  const office = await ctx.newPage()
  await login(office, 'ksiegowa')
  await office.goto(`/ksef/${id(3)}`)
  await office.getByRole('button', { name: 'Potwierdź: to nie faktura firmy' }).click()
  await expect(office.getByText(/Potwierdzone \(Księgowa Jaspis e2e\)/)).toBeVisible()
  expect(await status(office, 3)).toBe('rejected/none')
  await ctx.close()
})

import { expect, test, type Page } from '@playwright/test'

// Zakładka „Do zapłacenia”: kolejność po terminie, kod QR albo powód jego braku, „Zapłacono” z „Cofnij”, dodawanie faktur.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const SHOTS = process.env.E2E_ZRZUTY

async function enter(page: Page) {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-zaplata', 'e2e'))
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'zaplata@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
    headers: { origin: ORIGIN },
  })
  expect(res.status(), await res.text()).toBe(200)
  const state = await (await page.request.get('/api/privacy-consent')).json()
  if (!state.accepted) await page.request.post('/api/privacy-consent', { data: { version: state.version } })
  await page.goto('/invoices/do-zaplacenia')
  await expect(page.getByRole('heading', { name: 'Do zapłacenia' })).toBeVisible()
  await expect(page.getByRole('article').first()).toBeVisible()
}
const card = (page: Page, number: string) => page.getByRole('article', { name: `Faktura ${number}` })

test('Do zapłacenia: kolejność, kody QR, „Zapłacono” i „Cofnij”, dodanie faktury', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  await enter(page)

  const names = await page.getByRole('article').evaluateAll(els => els.map(e => e.getAttribute('aria-label')))
  expect(names).toEqual([
    'Faktura E/2026/99812',
    'Faktura SB/77/2026',
    'Faktura 45/12/2026',
    'Faktura FV/118/12/2026',
    'Faktura BD/501/2026',
  ])
  const energia = card(page, 'E/2026/99812')
  await expect(energia.getByRole('img', { name: /Kod QR przelewu/ })).toBeVisible()
  await expect(energia.getByText('2 dni po terminie')).toBeVisible()
  await expect(card(page, '45/12/2026').getByText('У рахунку немає IBAN')).toBeVisible()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/komputer.png`, fullPage: true })

  // Dane do skopiowania: przy kodzie QR po rozwinięciu
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await energia.getByRole('button', { name: 'Dane do przelewu' }).click()
  await energia.getByRole('button', { name: 'Kopiuj: Рахунок (IBAN)' }).click()
  await expect(energia.getByText('Skopiowano')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('UA213223130000026007233566001')

  await energia.getByRole('button', { name: 'Zapłacono' }).click()
  await expect(energia).toHaveCount(0)
  await page.getByRole('button', { name: 'Відмінити', exact: true }).click()
  await expect(energia).toBeVisible()

  await page.getByRole('button', { name: 'Dodaj faktury' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Odrzucony sprzedawca')).toHaveCount(0)
  await dialog.getByText('Papiernia Arkusz').click()
  await dialog.getByRole('button', { name: 'Dodaj (1)' }).click()
  await expect(card(page, 'PA/12/2026')).toBeVisible()
  await card(page, 'PA/12/2026').getByRole('button', { name: 'Usuń z listy' }).click()
  await expect(card(page, 'PA/12/2026')).toHaveCount(0)
  expect(errors).toEqual([])
})

test.describe('telefon', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  test('Do zapłacenia: kod QR jest duży, a strona nie przesuwa się w bok', async ({ page }) => {
    await enter(page)
    const qr = page.getByRole('img', { name: /Kod QR przelewu/ }).first()
    await expect(qr).toBeVisible()
    expect((await qr.boundingBox())!.width).toBeGreaterThanOrEqual(260)
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(over).toBeLessThanOrEqual(1)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/telefon.png` })
  })
})

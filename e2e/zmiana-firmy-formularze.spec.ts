import { expect, test, type Page } from '@playwright/test'
import { IS_UA } from '../lib/country'

// Audyt 29.12.2026 SEC-03 i SEC-04: dane jednej firmy nie mogą zostać w formularzu po przełączeniu na drugą.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const A = 'e2e-firma-a'

async function start(page: Page) {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-dwiefirmy', 'e2e'))
  const r = await page.request.post('/api/auth/login', {
    data: { email: 'dwiefirmy@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
    headers: { origin: ORIGIN },
  })
  expect(r.status(), await r.text()).toBe(200)
  const state = await (await page.request.get('/api/privacy-consent')).json()
  if (!state.accepted) await page.request.post('/api/privacy-consent', { data: { version: state.version } })
}

/** Przełącza firmę i zwraca, która jest teraz wybrana. */
async function switchTo(page: Page, name: 'Alfa e2e' | 'Beta e2e') {
  const switcher = page.locator('[data-tour="company-switcher"]').first()
  if ((await switcher.innerText()).includes(name)) return
  await switcher.press('Enter')
  await page.getByRole('menuitem', { name: new RegExp(name) }).click()
  await expect(switcher).toContainText(name)
}

test('Rozliczenie miesiąca: kwot poprzedniej firmy nie da się zapisać do nowej', async ({ page }) => {
  let release = () => {}
  const wait = new Promise<void>(r => (release = r))
  await page.route('**/api/closing?*', async route => {
    const q = new URL(route.request().url()).searchParams
    const a = q.get('company_id') === A
    if (!a) await wait
    const vat = a ? 7777 : 11
    await route.fulfill({
      json: {
        company: {
          id: q.get('company_id'),
          name: 'x',
          nip: '0',
          tax_form: 'pit_19',
          legal_form: 'jdg',
          vat_payer: true,
        },
        month: q.get('month'),
        totals: {
          revenue: 0,
          costs: 0,
          income: 0,
          vat_due: vat,
          vat_deductible: 0,
          vat_to_pay: vat,
          income_tax: 0,
          docs: 1,
          sales: 1,
          purchases: 0,
        },
        rule: { label: 'PIT', taxType: 'PIT', rate: 0.19, base: 'income', note: null },
        warnings: [],
        items: [],
        closing: null,
        changes: [],
        obligations: [],
        canClose: true,
      },
    })
  })
  await start(page)
  await page.goto('/rozliczenie?month=2026-11')
  await switchTo(page, 'Alfa e2e')
  const save = page.getByRole('button', { name: /Zapisz i wyślij/ })
  await expect(save).toBeVisible()
  await switchTo(page, 'Beta e2e')
  await expect(save).toHaveCount(0)
  release()
  await expect(save).toBeVisible()
  const sent = page.waitForRequest(r => r.url().includes('/api/tax-obligations') && r.method() === 'POST')
  await page.route('**/api/tax-obligations', route => route.fulfill({ json: { ok: true } }))
  await save.click()
  const body = (await sent).postDataJSON()
  expect(body.company_id).toBe('e2e-firma-b')
  expect(body.items.find((i: { tax_type: string }) => i.tax_type === 'VAT').amount).toBe(11)
})

test('PIT roczne: wpisany PIT-11 nie przechodzi do drugiej firmy, a zmiana firmy pyta o zgodę', async ({ page }) => {
  test.skip(IS_UA, 'moduł tylko PL')
  await start(page)
  await page.goto('/pit-roczne')
  await switchTo(page, 'Alfa e2e')
  await expect(page.getByLabel('Podatnik', { exact: true })).not.toHaveValue('')
  await page.getByRole('button', { name: /Dodaj PIT-11/ }).click()
  await page.getByLabel('Płatnik', { exact: true }).fill('Pracodawca Alfa')
  const asked = page.waitForEvent('dialog').then(async d => {
    expect(d.message()).toContain('niezapisane zeznanie')
    await d.accept()
  })
  await switchTo(page, 'Beta e2e')
  await asked
  await expect(page.getByLabel('Płatnik', { exact: true })).toHaveCount(0)
})

test('KPiR: ustawień podatkowych poprzedniej firmy nie widać, dopóki nie wczytają się ustawienia nowej', async ({
  page,
}) => {
  let release = () => {}
  const wait = new Promise<void>(r => (release = r))
  let slowB = false
  await page.route('**/api/ksiegi?*', async route => {
    const b = new URL(route.request().url()).searchParams.get('company_id') === 'e2e-firma-b'
    if (b && slowB) await wait
    await route.continue()
  })
  await start(page)
  await page.goto('/ksiegi')
  await switchTo(page, 'Alfa e2e')
  const main = page.locator('main')
  await expect(main.getByRole('tab').first()).toBeVisible()
  slowB = true
  await switchTo(page, 'Beta e2e')
  await expect(main.getByRole('tab')).toHaveCount(0)
  release()
  await expect(main.getByRole('tab').first()).toBeVisible()
})

test('Wiadomości: szkic zostaje w swojej rozmowie', async ({ page }) => {
  const thread = (id: string, name: string) => ({
    id,
    subject: `Rozmowa ${name}`,
    participants: [{ user_id: `x${id}`, name }],
    last_message_at: '2026-12-01T10:00:00Z',
    unread: 0,
    to_sign: 0,
  })
  const threads = [thread('t1', 'Klient Jeden'), thread('t2', 'Klient Dwa')]
  await page.route('**/api/messages/threads?*', r => r.fulfill({ json: { threads } }))
  await page.route(/\/api\/messages\/threads\/t\d\?/, r => {
    const t = threads.find(x => r.request().url().includes(`/${x.id}?`))!
    return r.fulfill({
      json: {
        thread: t,
        participants: [{ id: 'e2e-dwiefirmy', name: 'Ja', me: true, roles: [] }],
        messages: [],
        case: null,
        last_message_id: null,
      },
    })
  })
  await start(page)
  await page.goto('/messages')
  await page.getByRole('button', { name: /Rozmowa Klient Jeden/ }).click()
  const field = page.locator('main textarea')
  await field.fill('Poufne dla Klienta Jeden')
  await page.getByRole('button', { name: /Rozmowa Klient Dwa/ }).click()
  await expect(page.getByRole('heading', { name: 'Rozmowa Klient Dwa' })).toBeVisible()
  await expect(field).toHaveValue('')
  await page.getByRole('button', { name: /Rozmowa Klient Jeden/ }).click()
  await expect(field).toHaveValue('Poufne dla Klienta Jeden')
})

test('Wylogowanie przeładowuje kartę: w pamięci nie zostaje nic po poprzedniej osobie', async ({ page }) => {
  await start(page)
  await page.goto('/client')
  await expect(page.locator('[data-tour="company-switcher"]').first()).toBeVisible()
  await page.evaluate(() => Object.assign(window, { poprzednia: true }))
  await page.locator('[data-tour="account-menu"]').press('Enter')
  await page.getByRole('menuitem', { name: /Wyloguj/ }).click()
  await expect.poll(() => page.evaluate(() => 'poprzednia' in window).catch(() => true)).toBe(false)
  await expect(page.locator('#password')).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/login')
  expect((await page.request.get('/api/client')).status()).not.toBe(200)
})

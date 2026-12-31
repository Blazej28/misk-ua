import { expect, test } from '@playwright/test'

// „Zapisz” na karcie MiSKi: zakładka znika z menu (i wraca) od razu, bez odświeżania strony.
// Odpowiedź modelu jest podstawiona; zapis (/api/si-msk/potwierdz) i menu działają naprawdę.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const HREF = '/hr/delegowanie'
const LABEL = 'Delegowanie za granicę (A1)'

test.use({ viewport: { width: 1300, height: 1000 } })

test('MiSKa ukrywa i przywraca zakładkę bez odświeżania strony', async ({ page }) => {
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
  const reset = () =>
    page.request.put('/api/company-modules/moje', {
      data: { companyId: 'e2e-firma', tabs: { [HREF]: false } },
      headers,
    })
  expect((await reset()).ok()).toBe(true)

  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
  const pendingWrite = async (akcja: 'ukryj' | 'pokaz') => {
    const r = await page.request.post(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/miska_pending_writes`, {
      headers: { apikey: key, authorization: `Bearer ${key}`, prefer: 'return=representation' },
      data: {
        user_id: 'e2e-wlasciciel',
        company_id: 'e2e-firma',
        channel: 'app',
        tool: 'moduly',
        args: { akcja, zakladka: LABEL },
        question: `Test: ${akcja}?`,
      },
    })
    expect(r.status(), await r.text()).toBe(201)
    return String((await r.json())[0].id)
  }
  let akcja: 'ukryj' | 'pokaz' = 'ukryj'
  await page.route('**/api/si-msk/chat', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    const pendingId = await pendingWrite(akcja)
    await route.fulfill({
      json: {
        answer: 'Kliknij „Zapisz”.',
        actions: [{ type: 'confirm', op: 'tool-write', pendingId, question: `Test: ${akcja}?`, href: '' }],
      },
    })
  })

  await page.goto('/hr/te-same-osoby')
  // tylko pozycja menu: odpowiedź MiSKi w czacie po zapisie też zawiera link do tego ekranu
  const link = page.locator(`a[data-sidebar="menu-sub-button"][href="${HREF}"]`)
  await expect(page.getByRole('button', { name: 'Otwórz czat z MiSKą' })).toBeVisible()
  await expect(link).toBeVisible()
  await page.evaluate(() => ((window as unknown as { bezOdswiezenia: boolean }).bezOdswiezenia = true))

  await page.getByRole('button', { name: 'Otwórz czat z MiSKą' }).click()
  const input = page.getByLabel('Pytanie do MiSKi')
  const save = async () => {
    await input.fill('zakładka')
    await page.getByRole('button', { name: 'Wyślij pytanie' }).click()
    await page.getByRole('button', { name: /^(Zapisz|Зберегти)$/ }).click()
  }
  await save()
  await expect(link).toBeHidden()
  akcja = 'pokaz'
  await save()
  await expect(link).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { bezOdswiezenia?: boolean }).bezOdswiezenia)).toBe(true)
})

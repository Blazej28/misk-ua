import { expect, test, type Page } from '@playwright/test'

// Wymuszana polityka treści (CSP, next.config.mjs): obcy skrypt nie działa, a funkcje, które łatwo nią zepsuć
// (PDF faktury z fetch(data:…), mapa budowy, podgląd pliku z magazynu w ramce), działają dalej.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

async function login(page: Page, id: string, email: string) {
  await page.addInitScript(k => localStorage.setItem(`misk-tour-welcome:${k}`, 'e2e'), id)
  const headers = { origin: ORIGIN }
  const res = await page.request.post('/api/auth/login', {
    data: { email, password: process.env.E2E_PASSWORD ?? '' },
    headers,
  })
  expect(res.status()).toBe(200)
  const consent = await (await page.request.get('/api/privacy-consent')).json()
  if (!consent.accepted)
    await page.request.post('/api/privacy-consent', { data: { version: consent.version }, headers })
}

/** Zablokowania zgłoszone przez przeglądarkę. „eval” to próba biblioteki zod (złapana, ma ścieżkę bez eval). */
async function watchCsp(page: Page) {
  const blocked: string[] = []
  await page.exposeFunction('zgloszenieCsp', (v: string) => blocked.push(v))
  await page.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', e => {
      if (e.blockedURI !== 'eval')
        (window as unknown as { zgloszenieCsp: (v: string) => void }).zgloszenieCsp(
          `${e.effectiveDirective} ${e.blockedURI}`,
        )
    }),
  )
  return blocked
}

test('CSP: „Pobierz PDF” faktury działa', async ({ page }) => {
  const blocked = await watchCsp(page)
  await login(page, 'e2e-wlasciciel', 'wlasciciel@e2e.example.test')
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })
  const res = await page.request.post('/api/invoicing/invoices', {
    headers: { origin: ORIGIN },
    data: {
      company_id: 'e2e-firma',
      issue_date: today,
      sale_date: today,
      currency: 'UAH',
      buyer_id_type: 'NONE',
      buyer_name: 'Klient CSP',
      items: [{ name: 'Usługa CSP', quantity: 1, unit_price: 100, vat_rate: '20' }],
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
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/)
  expect(blocked).toEqual([])
})

test('CSP: mapa budowy i plik z magazynu w ramce działają, obcy skrypt i ramka nie', async ({ page }) => {
  const blocked = await watchCsp(page)
  const html = (t: string) => ({ contentType: 'text/html', body: `<p>${t}</p>` })
  await page.route('https://maps.google.com/**', r => r.fulfill(html('mapa testowa')))
  await page.route('https://e2e.supabase.co/**', r => r.fulfill(html('plik testowy')))
  await page.route('https://obca.example/**', r =>
    r.fulfill({ contentType: 'text/javascript', body: 'window.obcy = 1' }),
  )
  await login(page, 'e2e-dwiefirmy', 'dwiefirmy@e2e.example.test')
  await page.goto('/invoices/projects/00000000-0000-4000-8000-0000000000a9')
  const map = page.locator('iframe[src^="https://maps.google.com/"]')
  await map.scrollIntoViewIfNeeded()
  await expect(map.contentFrame().getByText('mapa testowa')).toBeVisible()

  const add = (tag: 'iframe' | 'script', src: string) =>
    page.evaluate(
      ([t, s]) => {
        const el = document.createElement(t) as HTMLIFrameElement
        el.id = 'csp-test'
        el.src = s
        document.body.appendChild(el)
      },
      [tag, src],
    )
  await add('iframe', 'https://e2e.supabase.co/plik')
  await expect(page.locator('iframe#csp-test').contentFrame().getByText('plik testowy')).toBeVisible()
  expect(blocked).toEqual([])

  await add('script', 'https://obca.example/a.js')
  await add('iframe', 'https://obca.example/ramka')
  await expect.poll(() => blocked.length).toBe(2)
  expect(blocked[0]).toContain('script-src')
  expect(blocked[1]).toContain('frame-src')
  expect(await page.evaluate(() => 'obcy' in window)).toBe(false)
})

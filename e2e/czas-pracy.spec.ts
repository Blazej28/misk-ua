import { expect, test, type Page } from '@playwright/test'

// Licznik czasu pracy przy kliencie w prawdziwej przeglądarce i na prawdziwej bazie (Billing Chaos 22.12.2026, CH-T01):
// utracona odpowiedź, brak sieci i dwa okna. Zapisany czas nie może być krótszy od pracy ani dłuższy od zegara.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const API = '/api/office/time/auto'

async function work(pages: Page[], ms: number) {
  const end = Date.now() + ms
  for (let i = 0; Date.now() < end; i++) {
    for (const p of pages) await p.mouse.move(200 + (i % 50), 300)
    await pages[0].waitForTimeout(500)
  }
}

test('czas pracy: utracona odpowiedź, brak sieci i dwa okna nie gubią ani nie dublują sekund', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-ksiegowa', 'e2e'))
  const login = await page.request.post('/api/auth/login', {
    data: { email: 'ksiegowa@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
    headers: { origin: ORIGIN },
  })
  expect(login.status()).toBe(200)
  const consent = await (await page.request.get('/api/privacy-consent')).json()
  if (!consent.accepted) await page.request.post('/api/privacy-consent', { data: { version: consent.version } })
  const saved = async () => {
    const r = await page.request.get(`${API}?company_id=e2e-firma`)
    expect(r.status()).toBe(200)
    return (await r.json()).seconds as number
  }
  const before = await saved()
  const start = Date.now()
  const elapsed = () => Math.ceil((Date.now() - start) / 1000)

  // Serwer zapisuje, ale odpowiedź nie dociera; „lost” = trzeba ponowić ten sam odcinek
  let mode: 'lost' | 'offline' | 'ok' = 'lost'
  let reached = 0
  await page.context().route(`**${API}`, async route => {
    if (route.request().method() !== 'POST' || mode === 'ok') return route.fallback()
    if (mode === 'lost') {
      await route.fetch()
      reached++
    }
    return route.abort()
  })
  const pill = (p: Page) => p.getByTitle(/przy firmie/)
  await page.goto('/companies/czas-pracy')
  await expect(pill(page)).toBeVisible()
  const second = await page.context().newPage()
  await second.goto('/companies/czas-pracy')
  await expect(pill(second)).toBeVisible()

  await work([page, second], 12_000)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await second.close()
  await page.goto('/companies')
  await expect.poll(() => reached).toBeGreaterThan(0)

  mode = 'offline'
  await expect(pill(page)).toBeVisible()
  await work([page], 11_000)
  await page.goto('/companies/czas-pracy')

  mode = 'ok'
  await page.reload()
  await expect
    .poll(async () => (await saved()) - before, { message: 'czas z przerwy w sieci dochodzi sam' })
    .toBeGreaterThanOrEqual(18)
  expect((await saved()) - before, 'dwa okna i ponowienia nie dają więcej niż zegar').toBeLessThanOrEqual(elapsed() + 1)
})

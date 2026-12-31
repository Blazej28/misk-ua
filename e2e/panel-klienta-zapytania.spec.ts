import { expect, test } from '@playwright/test'

// Audyt 360, PERF-23: karty Panelu klienta nie pobierają tej samej listy dwa razy.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const LISTS = ['/api/braki', '/api/ksef/client-questions', '/api/client/purchases-due', '/api/invoicing/invoices']

test('Panel klienta: każda lista pobrana raz', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-dwiefirmy', 'e2e'))
  const r = await page.request.post('/api/auth/login', {
    data: { email: 'dwiefirmy@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
    headers: { origin: ORIGIN },
  })
  expect(r.status(), await r.text()).toBe(200)
  const state = await (await page.request.get('/api/privacy-consent')).json()
  if (!state.accepted) await page.request.post('/api/privacy-consent', { data: { version: state.version } })

  const seen: string[] = []
  page.on('request', q => {
    const u = new URL(q.url())
    if (q.method() === 'GET' && u.pathname.startsWith('/api/')) seen.push(u.pathname + u.search)
  })
  await page.goto('/client')
  await expect(page.getByText('Do zrobienia dziś').first()).toBeVisible()
  // Panel odświeża liczniki w tle, więc sieć nigdy nie milknie: liczymy zapytania z 8 s wczytywania
  await page.waitForTimeout(8000)
  const asked = seen.filter(u => LISTS.includes(u.split('?')[0]))
  expect(new Set(asked.map(u => u.split('?')[0])).size, asked.join('\n')).toBeGreaterThanOrEqual(3)
  expect(asked.filter((u, i) => asked.indexOf(u) !== i)).toEqual([])
  expect(seen.length, seen.join('\n')).toBeLessThanOrEqual(60)
})

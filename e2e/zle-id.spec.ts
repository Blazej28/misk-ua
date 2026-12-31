import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

// Odporność API (audyt 18.12.2026 R2-INF-01): każda trasa z [id] wywołana ze złym identyfikatorem
// (nieistniejący uuid, liczba, tekst z apostrofem) jako zalogowany właściciel nie może zwrócić 5xx.
// Zły lub obcy wpis to 400/403/404, nie awaria serwera. Dane: e2e/seed.mjs (firma „Zefir e2e”), tylko laboratorium.

const EMAIL = 'wlasciciel@e2e.example.test'
const PASSWORD = process.env.E2E_PASSWORD ?? ''
const API = path.join(__dirname, '..', 'app', 'api')
const BAD = ['00000000-0000-4000-8000-0000000000ff', '1', "abc'x"]
const METHODS = ['GET', 'PATCH', 'PUT', 'DELETE', 'POST'] as const

function routes(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return routes(p)
    return e.name === 'route.ts' && p.includes('[') && !p.includes('[...') ? [p] : []
  })
}

test('trasy API ze złym id nie zwracają 5xx', async ({ page, baseURL }) => {
  test.setTimeout(240_000)
  expect(PASSWORD, 'brak E2E_PASSWORD').not.toBe('')
  const login = await page.request.post('/api/auth/login', {
    data: { email: EMAIL, password: PASSWORD },
    headers: { origin: baseURL! },
  })
  expect(login.status(), await login.text()).toBe(200)

  const jobs: { method: (typeof METHODS)[number]; url: string }[] = []
  for (const file of routes(API)) {
    const src = fs.readFileSync(file, 'utf8')
    const segs = path.relative(API, path.dirname(file)).split(path.sep)
    for (const method of METHODS) {
      if (!new RegExp(`export (async )?(function|const) ${method}\\b`).test(src)) continue
      for (const id of BAD) {
        const url = `/api/${segs.map(s => (s.startsWith('[') ? (/company/i.test(s) ? 'e2e-firma' : encodeURIComponent(id)) : s)).join('/')}`
        jobs.push({ method, url })
      }
    }
  }
  expect(jobs.length).toBeGreaterThan(300)

  const bad: string[] = []
  const data = { company_id: 'e2e-firma', status: 'x', name: 'x' }
  let i = 0
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (i < jobs.length) {
        const j = jobs[i++]
        const res = await page.request.fetch(j.url, {
          method: j.method,
          data: j.method === 'GET' ? undefined : data,
          headers: { origin: baseURL! },
          maxRedirects: 0,
          failOnStatusCode: false,
        })
        if (res.status() >= 500) bad.push(`${res.status()} ${j.method} ${j.url} ${(await res.text()).slice(0, 120)}`)
      }
    }),
  )
  expect(bad, `Odpowiedzi 5xx przy złym id:\n${bad.join('\n')}`).toEqual([])
})

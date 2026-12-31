import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEMO_ALLOWED_MUTATIONS } from '@/lib/demo/api-allowed'
import { demoBlockedApi, demoBlockedExplicitly } from '@/lib/demo/api-block'

// Audyt 20.12.2026, K2-06: w demo działają tylko trasy z listy dozwolonych, a nowa trasa musi dostać decyzję.

const ROOT = join(__dirname, '..')
const METHODS = ['POST', 'PUT', 'PATCH', 'DELETE']

function mutatingRoutes(): { path: string; method: string }[] {
  const out: { path: string; method: string }[] = []
  for (const f of readdirSync(join(ROOT, 'app/api'), { recursive: true, encoding: 'utf8' })) {
    const file = f.replace(/\\/g, '/')
    if (!file.endsWith('/route.ts')) continue
    const src = readFileSync(join(ROOT, 'app/api', file), 'utf8')
    const path = `/api/${file.replace(/\/route\.ts$/, '')}`
    for (const method of METHODS)
      if (new RegExp(`export (async )?(function|const) ${method}\\b|export \\{[^}]*\\b${method}\\b`).test(src))
        out.push({ path, method })
  }
  return out
}
const concrete = (p: string) => p.replace(/\[[^\]]+\]/g, 'abc-123')
const routes = mutatingRoutes()
const allowed = new Set(
  DEMO_ALLOWED_MUTATIONS.flatMap(l => {
    const [path, methods] = l.split(' ')
    return methods.split(',').map(m => `${m} ${path}`)
  }),
)

describe('Demo: lista dozwolonych tras', () => {
  it('każda trasa zmieniająca dane ma decyzję: dozwolona w demo albo zablokowana z powodem', () => {
    expect(routes.length).toBeGreaterThan(400)
    const missing = routes
      .filter(r => !allowed.has(`${r.method} ${r.path}`) && !demoBlockedExplicitly(r.method, concrete(r.path)))
      .map(r => `${r.method} ${r.path}`)
    expect(missing, 'dopisz do lib/demo/api-allowed.ts albo zablokuj w lib/demo/api-block.ts').toEqual([])
  })

  it('na liście nie ma tras, których nie ma w kodzie, ani tras zablokowanych', () => {
    const real = new Set(routes.map(r => `${r.method} ${r.path}`))
    expect([...allowed].filter(a => !real.has(a))).toEqual([])
    const both = [...allowed].filter(a => {
      const [m, p] = a.split(' ')
      return demoBlockedExplicitly(m, concrete(p))
    })
    expect(both).toEqual([])
  })

  it('nieznana trasa jest zablokowana, a odczyt działa', () => {
    expect(demoBlockedApi('POST', '/api/nowa-integracja')).toBe(true)
    expect(demoBlockedApi('GET', '/api/nowa-integracja')).toBe(false)
    expect(demoBlockedApi('POST', '/api/invoicing/invoices')).toBe(false)
    expect(demoBlockedApi('post', '/api/invoicing/invoices/')).toBe(false)
    expect(demoBlockedApi('DELETE', '/api/invoicing/invoices')).toBe(true) // metoda spoza listy
  })

  it('demo nie wyśle deklaracji do Ministerstwa Finansów ani nie podłączy prawdziwych kont', () => {
    for (const p of ['/api/mf/wysylka', '/api/ecommerce/connections', '/api/client-comm/channels/meta-signup'])
      expect(demoBlockedApi('POST', p), p).toBe(true)
    expect(demoBlockedApi('GET', '/api/mf/wysylka')).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { fromStoreCache, toStoreCache } from '@/lib/store-cache'

/** Audyt SEC-36: co zostaje w przeglądarce w trakcie pracy i po wylogowaniu. */
describe('zapas listy firm w przeglądarce', () => {
  const samples = { companies: [{ id: 'demo' }], companyUsers: [{ id: 'cu-demo', company_id: 'demo' }] }

  it('zapisuje tylko firmy z serwera i role, bez danych przykładowych i firm bez dostępu', () => {
    const raw = toStoreCache(
      {
        companies: [{ id: 'demo' }, { id: 'A' }, { id: 'odebrana' }],
        companyUsers: [...samples.companyUsers, { id: 'cu-A', company_id: 'A' }],
      },
      samples,
    )
    expect(JSON.parse(raw!)).toEqual({ companies: [{ id: 'A' }], companyUsers: [{ id: 'cu-A', company_id: 'A' }] })
    expect(toStoreCache(samples, samples)).toBeNull()
  })

  it('ze starego, pełnego zapisu bierze tylko firmy i role', () => {
    const old = JSON.stringify({ companies: [{ id: 'A' }], companyUsers: [], users: [{ id: 'x' }], invoices: [{}] })
    expect(fromStoreCache(old)).toEqual({ companies: [{ id: 'A' }], companyUsers: [] })
    expect(fromStoreCache(null)).toEqual({ companies: [], companyUsers: [] })
  })

  it('store nie zapisuje w przeglądarce innych danych niż firmy i role', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('lib/store.tsx', 'utf8')
    const saves = [...src.matchAll(/localStorage\.setItem\(([^)]*)\)/g)].map(m => m[1])
    expect(saves).toEqual(['STORE_CACHE_KEY, cache'])
    expect(src).toContain('toStoreCache({ companies, companyUsers }, SAMPLES)')
  })
})

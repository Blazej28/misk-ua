import { afterEach, describe, expect, it } from 'vitest'
import { crossSiteBlocked } from '@/lib/security/same-origin'
import { cronAuthorized } from '@/lib/security/cron-auth'

const h = (o: Record<string, string>) => new Headers(o)

describe('CSRF: żądania z innej witryny', () => {
  it('przepuszcza odczyt i żądania z tej samej strony', () => {
    expect(crossSiteBlocked('GET', '/api/x', h({ origin: 'https://evil.example' }))).toBe(false)
    expect(crossSiteBlocked('POST', '/api/x', h({ host: 'pl.misk.work', origin: 'https://pl.misk.work' }))).toBe(false)
    expect(crossSiteBlocked('POST', '/api/x', h({ host: 'pl.misk.work' }))).toBe(false)
  })
  it('blokuje obcy Origin, Origin null i Sec-Fetch-Site cross-site', () => {
    expect(crossSiteBlocked('POST', '/api/x', h({ host: 'pl.misk.work', origin: 'https://evil.example' }))).toBe(true)
    expect(crossSiteBlocked('DELETE', '/api/x', h({ host: 'pl.misk.work', origin: 'https://sk.misk.work' }))).toBe(true)
    expect(crossSiteBlocked('POST', '/api/x', h({ host: 'pl.misk.work', origin: 'null' }))).toBe(true)
    expect(crossSiteBlocked('PATCH', '/api/x', h({ 'sec-fetch-site': 'cross-site' }))).toBe(true)
  })
  it('webhooki dostawców bez zmian', () => {
    expect(crossSiteBlocked('POST', '/api/whatsapp/meta-webhook', h({ 'sec-fetch-site': 'cross-site' }))).toBe(false)
    expect(crossSiteBlocked('POST', '/api/payu/notify/abc', h({ origin: 'https://payu.com' }))).toBe(false)
  })
})

describe('Cron: sekret w stałym czasie', () => {
  afterEach(() => {
    delete process.env.CRON_SECRET
  })
  it('wymaga poprawnego sekretu', () => {
    const req = (v?: string) => ({ headers: h(v ? { authorization: v } : {}) })
    expect(cronAuthorized(req('Bearer x'))).toBe(false)
    process.env.CRON_SECRET = 'tajny-sekret-testowy'
    expect(cronAuthorized(req('Bearer tajny-sekret-testowy'))).toBe(true)
    expect(cronAuthorized(req('Bearer zly'))).toBe(false)
    expect(cronAuthorized(req())).toBe(false)
  })
})

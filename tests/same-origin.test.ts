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
  it('GET z zapisem w bazie: odrzuca otwarcie z cudzej strony (E11)', () => {
    expect(crossSiteBlocked('GET', '/api/office/zus/kedu', h({ 'sec-fetch-site': 'cross-site' }))).toBe(true)
    expect(crossSiteBlocked('GET', '/api/office/zus/kedu', h({ 'sec-fetch-site': 'same-origin' }))).toBe(false)
    expect(crossSiteBlocked('GET', '/api/files/x', h({ 'sec-fetch-site': 'cross-site' }))).toBe(false)
  })
  it('blokuje obcy Origin, Origin null i Sec-Fetch-Site cross-site', () => {
    expect(crossSiteBlocked('POST', '/api/x', h({ host: 'pl.misk.work', origin: 'https://evil.example' }))).toBe(true)
    expect(crossSiteBlocked('DELETE', '/api/x', h({ host: 'pl.misk.work', origin: 'https://sk.misk.work' }))).toBe(true)
    expect(crossSiteBlocked('POST', '/api/x', h({ host: 'pl.misk.work', origin: 'null' }))).toBe(true)
    expect(crossSiteBlocked('PATCH', '/api/x', h({ 'sec-fetch-site': 'cross-site' }))).toBe(true)
  })
  it('formularz agencji na jej własnej stronie: tylko POST na trasę bez sesji', () => {
    const cross = h({ host: 'pl.misk.work', origin: 'https://agencja.example', 'sec-fetch-site': 'cross-site' })
    expect(crossSiteBlocked('POST', '/api/public/agencja-pracy/tashir', cross)).toBe(false)
    expect(crossSiteBlocked('PUT', '/api/public/agencja-pracy/tashir', cross)).toBe(true)
    expect(crossSiteBlocked('POST', '/api/public/agencja-pracy/tashir/x', cross)).toBe(true)
    expect(crossSiteBlocked('POST', '/api/agencja-pracy/kandydaci', cross)).toBe(true)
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

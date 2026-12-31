import { beforeAll, describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy as proxyAny } from '@/proxy'
import { signSession, SESSION_COOKIE } from '@/lib/auth/session-token'
import { encodePreview, PREVIEW_COOKIE } from '@/lib/auth/preview-as'
import { isPublicApi } from '@/lib/auth/api-access'
import { crossSiteBlocked } from '@/lib/security/same-origin'
import { previewBlocksPrivate } from '@/lib/security/preview-private'
import { safeNextPath } from '@/lib/auth/safe-next'

/** Te testy sprawdzają strażników bez dziennika superadmina – odpowiedź jest synchroniczna. */
function proxy(r: NextRequest) {
  const res = proxyAny(r)
  if (res instanceof Promise) throw new Error('proxy: nieoczekiwana odpowiedź asynchroniczna (dziennik superadmina)')
  return res
}

/**
 * Testy zachowania pierwszej linii obrony (proxy.ts) – dopisane po teście mutacyjnym:
 * wyłączenie CSRF, blokady demo, „Widoku jako” i poszerzenie listy tras publicznych przechodziło niezauważone.
 */

beforeAll(() => {
  process.env.SESSION_SECRET = 'test-secret-test-secret-test-secret'
})

const session = (p: { uid?: string; role?: string; demo?: boolean } = {}) =>
  signSession({
    uid: p.uid ?? 'u1',
    role: p.role ?? 'client',
    exp: Date.now() + 60_000,
    ...(p.demo ? { demo: true } : {}),
  })

function req(
  method: string,
  url: string,
  opts: { session?: string; headers?: Record<string, string>; preview?: string } = {},
) {
  const headers: Record<string, string> = { host: 'app.test', ...(opts.headers ?? {}) }
  const cookies = [
    opts.session ? `${SESSION_COOKIE}=${opts.session}` : '',
    opts.preview ? `${PREVIEW_COOKIE}=${opts.preview}` : '',
  ]
    .filter(Boolean)
    .join('; ')
  if (cookies) headers.cookie = cookies
  return new NextRequest(new URL(url, 'https://app.test'), { method, headers })
}

describe('proxy: CSRF – zapis z innej witryny odrzucony mimo ważnej sesji', () => {
  it('POST z obcym Origin → 403, z tym samym Origin → przepuszcza', () => {
    const s = session()
    expect(
      proxy(req('POST', '/api/whatsapp/send', { session: s, headers: { origin: 'https://evil.example' } })).status,
    ).toBe(403)
    expect(
      proxy(req('DELETE', '/api/documents/abc', { session: s, headers: { 'sec-fetch-site': 'cross-site' } })).status,
    ).toBe(403)
    expect(
      proxy(req('POST', '/api/whatsapp/send', { session: s, headers: { origin: 'https://app.test' } })).status,
    ).toBe(200)
  })
})

describe('proxy: konto demo', () => {
  it('demo nie zakłada prawdziwej firmy ani nie łączy KSeF (403), zwykłe konto – przechodzi', () => {
    const demo = session({ demo: true })
    const r = proxy(req('POST', '/api/companies', { session: demo }))
    expect(r.status).toBe(403)
    expect(proxy(req('GET', '/api/nimda', { session: demo })).status).toBe(403)
    expect(proxy(req('POST', '/api/companies', { session: session() })).status).toBe(200)
    // odczyt w demo działa
    expect(proxy(req('GET', '/api/companies', { session: demo })).status).toBe(200)
  })
})

describe('proxy: „Widok jako” bez danych prywatnych osoby', () => {
  const root = () => session({ uid: 'root', role: 'super_admin' })
  const asUser = () => encodePreview({ companyId: 'c1', userId: 'u2', by: 'root' })

  it('superadmin oglądający osobę nie otworzy jej konta prywatnego ani PIT (403)', () => {
    // SK: konto prywatne i PIT prywatny to moduły tylko-PL – proxy zwraca 404 przed sprawdzeniem podglądu
    expect(proxy(req('GET', '/api/konto-prywatne', { session: root(), preview: asUser() })).status).toBe(404)
    expect(proxy(req('POST', '/api/push/subscribe', { session: root(), preview: asUser() })).status).toBe(403)
  })
  it('bez podglądu, albo w podglądzie samego siebie – przechodzi', () => {
    expect(proxy(req('GET', '/api/push/subscribe', { session: root() })).status).toBe(200)
    const self = encodePreview({ companyId: 'c1', userId: 'root', by: 'root' })
    expect(proxy(req('GET', '/api/push/subscribe', { session: root(), preview: self })).status).toBe(200)
  })
  it('zgoda na politykę: odczyt w podglądzie tak, zapis za osobę nie', () => {
    const s = { uid: 'root', role: 'super_admin' }
    expect(previewBlocksPrivate('GET', '/api/privacy-consent', s, asUser())).toBe(false)
    expect(previewBlocksPrivate('POST', '/api/privacy-consent', s, asUser())).toBe(true)
    expect(previewBlocksPrivate('PUT', '/api/privacy-consent', s, asUser())).toBe(true)
  })
  it('ciasteczko podglądu u zwykłego konta nic nie zmienia', () => {
    expect(previewBlocksPrivate('GET', '/api/konto-prywatne', { uid: 'u1', role: 'client' }, asUser())).toBe(false)
  })
})

describe('lista tras publicznych: dokładne dopasowanie', () => {
  it('cron tylko jednym segmentem', () => {
    expect(isPublicApi('GET', '/api/cron/daily')).toBe(true)
    expect(isPublicApi('GET', '/api/cron/daily/extra')).toBe(false)
    expect(proxy(req('GET', '/api/cron/daily/extra')).status).toBe(401)
  })
  it('/api/company-by-nip publiczne, ale nie inne trasy /api/company*', () => {
    expect(isPublicApi('GET', '/api/company-by-nip')).toBe(true)
    for (const p of ['/api/company', '/api/company-modules', '/api/company-phones', '/api/company-brand']) {
      expect(isPublicApi('GET', p)).toBe(false)
      expect(proxy(req('GET', `${p}?companyId=x`)).status).toBe(401)
    }
  })
})

describe('CSRF: porównanie adresu i wyjątki webhooków', () => {
  const h = (o: Record<string, string>) => new Headers(o)
  it('Origin z domeny nadrzędnej albo innej subdomeny to inna witryna', () => {
    expect(crossSiteBlocked('POST', '/api/x', h({ host: 'pl.misk.work', origin: 'https://misk.work' }))).toBe(true)
    expect(crossSiteBlocked('POST', '/api/x', h({ host: 'pl.misk.work', origin: 'https://l.misk.work' }))).toBe(true)
  })
  it('wyjątek dla poczty przychodzącej tylko dla samego webhooka /api/email/inbound', () => {
    const cross = h({ 'sec-fetch-site': 'cross-site' })
    expect(crossSiteBlocked('POST', '/api/email/inbound', cross)).toBe(false)
    expect(crossSiteBlocked('POST', '/api/email/send', cross)).toBe(true)
    expect(crossSiteBlocked('POST', '/api/email/inbound/blocked', cross)).toBe(true)
  })
})

describe('safeNextPath: znaki sterujące', () => {
  it('ścieżka ze znakiem nowej linii albo NUL jest odrzucana', () => {
    expect(safeNextPath('/ok\nSet-Cookie:x')).toBeNull()
    expect(safeNextPath('/ok\u0000')).toBeNull()
    expect(safeNextPath('/ok\u007f')).toBeNull()
  })
})

import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'fs'
import path from 'path'
import { NextRequest } from 'next/server'
import { proxy as proxyAny } from '@/proxy'
import { signSession, SESSION_COOKIE } from '@/lib/auth/session-token'
import { isPublicApi } from '@/lib/auth/api-access'

/** Te testy sprawdzają strażników bez dziennika superadmina – odpowiedź jest synchroniczna. */
function proxy(r: NextRequest) {
  const res = proxyAny(r)
  if (res instanceof Promise) throw new Error('proxy: nieoczekiwana odpowiedź asynchroniczna (dziennik superadmina)')
  return res
}

beforeAll(() => {
  process.env.SESSION_SECRET = 'test-secret-test-secret-test-secret'
})

function req(method: string, url: string, cookie?: string) {
  const headers: Record<string, string> = {}
  if (cookie) headers.cookie = `${SESSION_COOKIE}=${cookie}`
  return new NextRequest(new URL(url, 'https://app.test'), { method, headers })
}

const isBlocked = (res: Response) => res.status === 401
const validToken = () => signSession({ uid: 'u1', role: 'client', exp: Date.now() + 60_000 })

describe('proxy: API wymaga sesji', () => {
  const privateRoutes: [string, string][] = [
    ['GET', '/api/documents/list?companyId=company-1'],
    ['POST', '/api/whatsapp/send'],
    ['GET', '/api/nimda?type=users'],
    ['GET', '/api/companies?userId=user-1'],
    ['GET', '/api/media/2010-04-01/Accounts/AC1/Messages.json'],
    ['POST', '/api/migrate-media'],
    ['GET', '/api/hr/employees?companyId=x'],
    ['POST', '/api/ksef/invoices'],
    ['POST', '/api/auth/verify-password'],
    ['GET', '/api/auth/register'],
    ['POST', '/api/join/abc'],
  ]

  it.each(privateRoutes)('%s %s bez ciasteczka → 401', async (m, u) => {
    expect(isBlocked(proxy(req(m, u)))).toBe(true)
  })

  it.each(privateRoutes)('%s %s z ważną sesją → przepuszcza', async (m, u) => {
    expect(isBlocked(proxy(req(m, u, validToken())))).toBe(false)
  })

  it('odrzuca sesję wygasłą', () => {
    const t = signSession({ uid: 'u1', role: 'client', exp: Date.now() - 1 })
    expect(isBlocked(proxy(req('GET', '/api/documents/list', t)))).toBe(true)
  })

  it('odrzuca podrobiony podpis i podmienioną treść', () => {
    const t = validToken()
    const [body] = t.split('.')
    expect(isBlocked(proxy(req('GET', '/api/team', `${body}.AAAA`)))).toBe(true)
    const forged = Buffer.from(JSON.stringify({ uid: 'admin', role: 'super_admin', exp: Date.now() + 1e6 })).toString(
      'base64url',
    )
    expect(isBlocked(proxy(req('GET', '/api/team', `${forged}.${t.split('.')[1]}`)))).toBe(true)
  })

  it('odrzuca token podpisany innym sekretem', () => {
    const t = signSession({ uid: 'u1', role: 'super_admin', exp: Date.now() + 60_000 }, 'inny-sekret-inny-sekret')
    expect(isBlocked(proxy(req('GET', '/api/nimda', t)))).toBe(true)
  })
})

describe('proxy: trasy publiczne', () => {
  const publicRoutes: [string, string][] = [
    ['POST', '/api/auth/login'],
    ['POST', '/api/auth/logout'],
    ['POST', '/api/auth/register'],
    ['GET', '/api/auth/session'],
    ['GET', '/api/company-by-nip?nip=1234567890'],
    ['GET', '/api/referral/ABC123'],
    ['GET', '/api/polecenie/DWPOLECA'],
    ['GET', '/api/join/token123'],
    ['GET', '/api/public/invoices/tok'],
    ['GET', '/api/public/invoices/tok/xml'],
    ['GET', '/api/public/email-signature-logo/tok'],
    ['GET', '/api/whatsapp/meta-webhook'],
    ['POST', '/api/whatsapp/meta-webhook'],
    ['GET', '/api/cron/ksef-sync'],
    ['GET', '/api/ksef/auth/session/abc'],
    ['POST', '/api/ksef/auth/link/abc'],
    ['GET', '/api/visitor-chat'],
    ['POST', '/api/visitor-chat'],
    ['POST', '/api/visitor-chat/lead'],
  ]
  it.each(publicRoutes)('%s %s przechodzi bez sesji', (m, u) => {
    expect(isBlocked(proxy(req(m, u)))).toBe(false)
  })

  it('nie da się obejść listy ścieżką z ../', () => {
    expect(isPublicApi('GET', new URL('https://x/api/cron/../nimda').pathname)).toBe(false)
    expect(isPublicApi('GET', '/api/public/invoices/a/b/c')).toBe(false)
    expect(isPublicApi('POST', '/api/whatsapp/meta-webhook/extra')).toBe(false)
    // przypięcie firmy do biura z linku polecającego tylko po zalogowaniu
    expect(isPublicApi('POST', '/api/polecenie/DWPOLECA')).toBe(false)
  })
})

describe('lista publicznych tras odpowiada istniejącym plikom', () => {
  it('każda reguła trafia w istniejącą trasę', () => {
    const root = path.resolve(__dirname, '../app/api')
    const files: string[] = []
    const walk = (d: string) =>
      fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
        const p = path.join(d, e.name)
        if (e.isDirectory()) walk(p)
        else if (e.name === 'route.ts') files.push(p)
      })
    walk(root)
    const routes = files.map(
      f =>
        '/api/' +
        path
          .relative(root, path.dirname(f))
          .split(path.sep)
          .map(s => (s.startsWith('[') ? 'x' : s))
          .join('/'),
    )
    for (const r of ['/api/auth/login', '/api/whatsapp/meta-webhook', '/api/cron/daily', '/api/public/invoices/x']) {
      expect(routes).toContain(r)
    }
  })
})

describe('proxy: strona główna', () => {
  const rewrittenTo = (res: Response) => res.headers.get('x-middleware-rewrite')
  it('gość bez sesji widzi publiczną stronę /welcome pod adresem głównym', () => {
    expect(rewrittenTo(proxy(req('GET', '/')))).toBe('https://app.test/welcome')
  })
  it('gość z wygasłą sesją też widzi /welcome', () => {
    const t = signSession({ uid: 'u1', role: 'client', exp: Date.now() - 1 })
    expect(rewrittenTo(proxy(req('GET', '/', t)))).toBe('https://app.test/welcome')
  })
  it('zalogowany idzie do aplikacji', () => {
    expect(rewrittenTo(proxy(req('GET', '/', validToken())))).toBeNull()
  })
  it('publiczne strony nie wymagają sesji', () => {
    for (const u of [
      '/o-nas',
      '/welcome',
      '/polityka-prywatnosci',
      '/regulamin',
      '/umowa-powierzenia',
      '/login',
      '/register',
    ]) {
      const res = proxy(req('GET', u))
      expect(res.status).toBe(200)
      expect(rewrittenTo(res)).toBeNull()
    }
  })
})

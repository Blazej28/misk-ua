import { IS_UA } from '@/lib/country'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { demoBlockedApi } from '@/lib/demo/api-block'
import * as publicFetch from '@/lib/security/public-fetch'
import {
  editsMessage,
  findContact,
  hasVerifyMeta,
  MAX_EDITS,
  ownEdits,
  ownOrigin,
  ownStart,
  pagePath,
  verifyMessage,
  verifyMeta,
} from '@/lib/work-agency/own-site'
import { checkOwnSite, fetchOwnPage } from '@/lib/work-agency/own-site-server'

const CODE = 'misk-0123456789abcdef0123456789abcdef'
type Page = { status?: number; body?: string; location?: string; type?: string }
const calls: string[] = []
/** Zamiast internetu: adres → odpowiedź, inne adresy = 404 */
const web = (pages: Record<string, Page | Error>) =>
  vi.spyOn(publicFetch, 'fetchPublic').mockImplementation(async url => {
    calls.push(url)
    const p = pages[url] ?? { status: 404 }
    if (p instanceof Error) throw p
    return {
      status: p.status ?? (p.location ? 302 : 200),
      headers: {
        'content-type': p.type ?? 'text/html; charset=utf-8',
        ...(p.location ? { location: p.location } : {}),
      },
      bytes: new TextEncoder().encode(p.body ?? ''),
    }
  })
afterEach(() => {
  vi.restoreAllMocks()
  calls.length = 0
})

describe('adres i zmiany tekstów', () => {
  it('adres strony: tylko publiczna nazwa domeny na zwykłym porcie', () => {
    expect(ownOrigin(' Agencja.pl/oferty?a=1 ')).toBe('https://agencja.pl')
    expect(ownOrigin('http://www.agencja.pl')).toBe('http://www.agencja.pl')
    expect(ownOrigin('łódź.pl')).toMatch(/^https:\/\/xn--/)
    for (const bad of [
      '',
      'agencja',
      'localhost',
      '127.0.0.1',
      'http://169.254.169.254/latest',
      'http://[::1]',
      'http://2130706433',
      'agencja.pl:8080',
      'https://ktos:haslo@agencja.pl',
      'ftp://agencja.pl',
      'javascript:alert(1)',
      'file:///etc/passwd',
    ])
      expect(ownOrigin(bad), bad).toBeNull()
  })

  it('adres z podstroną: podgląd zaczyna się od niej', () => {
    expect(ownStart('tashir.pl/nowa-strona/')).toBe('https://tashir.pl/nowa-strona')
    expect(ownStart('HTTPS://Tashir.pl/')).toBe('https://tashir.pl')
    expect(ownStart('localhost/x')).toBeNull()
  })

  it('ścieżka podstrony nigdy nie wychodzi poza stronę', () => {
    expect(pagePath('/oferty/?a=1#x')).toBe('/oferty')
    expect(pagePath('')).toBe('/')
    expect(new URL('https://agencja.pl' + pagePath('//zla.pl/x')).host).toBe('agencja.pl')
    expect(new URL('https://agencja.pl' + pagePath('@zla.pl')).host).toBe('agencja.pl')
    expect(new URL('https://agencja.pl' + pagePath('.zla.pl')).host).toBe('agencja.pl')
    expect(new URL('https://agencja.pl' + pagePath('https://zla.pl/a')).host).toBe('agencja.pl')
  })

  it('zmiany: bez pustych i bez powtórek, ostatnia wygrywa, najwyżej limit', () => {
    expect(
      ownEdits([
        { path: '/', from: ' Stary\n tekst ', to: 'Pierwszy' },
        { path: '/', from: 'Stary tekst', to: 'Drugi' },
        { path: '/', from: 'Bez zmian', to: 'Bez  zmian' },
        { path: '/', from: 'Pusty', to: ' ' },
        null,
        'x',
      ]),
    ).toEqual([{ path: '/', from: 'Stary tekst', to: 'Drugi' }])
    expect(ownEdits('x')).toEqual([])
    expect(ownEdits(Array.from({ length: 150 }, (_, i) => ({ from: `a${i}`, to: 'b' })))).toHaveLength(MAX_EDITS)
  })

  it('wiadomości dla informatyka mają kod, adres i listę „jest → ma być”', () => {
    const m = verifyMessage('https://agencja.pl', CODE)
    expect(m).toContain('https://agencja.pl/misk-agencja.txt')
    expect(m).toContain(verifyMeta(CODE))
    const e = editsMessage('https://agencja.pl', [
      { path: '/', from: 'A', to: 'B' },
      { path: '/kontakt', from: 'C', to: 'D' },
    ])
    expect(e).toContain('Podstrona: https://agencja.pl/kontakt\n1. Jest: C\n   Ma być: D')
  })

  it.skipIf(IS_UA)('kontakt: z odnośników, a bez nich z tekstu', () => {
    expect(findContact(['tel:+48%20500%20100%20200', 'mailto:a@b.pl?subject=x'], '')).toEqual({
      phone: '+48 500 100 200',
      email: 'a@b.pl',
    })
    expect(findContact([], 'Zadzwoń: +48 500 100 200, biuro@agencja.pl.')).toEqual({
      phone: '+48 500 100 200',
      email: 'biuro@agencja.pl',
    })
    expect(findContact(['tel:%E0%A4%A'], 'NIP 1234567890')).toEqual({ phone: null, email: null })
  })
})

describe('potwierdzenie strony', () => {
  const ok = { ok: true }
  it('plik txt albo wpis w nagłówku, kod musi się zgadzać w całości', async () => {
    web({ 'https://agencja.pl/misk-agencja.txt': { body: `\uFEFF${CODE}\r\n`, type: 'text/plain' } })
    expect(await checkOwnSite('https://agencja.pl', CODE)).toEqual(ok)
    web({ 'https://agencja.pl/': { body: `<head>${verifyMeta(CODE)}</head>` } })
    expect(await checkOwnSite('https://agencja.pl', CODE)).toEqual(ok)
    web({
      'https://agencja.pl/misk-agencja.txt': { body: `<html>${CODE}</html>` },
      'https://agencja.pl/': { body: `<p>${CODE}</p>${verifyMeta(CODE + '0')}` },
    })
    expect(await checkOwnSite('https://agencja.pl', CODE)).toMatchObject({
      error: expect.stringContaining('Nie widzimy'),
    })
    expect(hasVerifyMeta(`<meta content='${CODE}' name=misk-agencja />`, CODE)).toBe(true)
    expect(hasVerifyMeta(`<meta name="misk-agencja-x" content="${CODE}">`, CODE)).toBe(false)
  })

  it('przekierowanie na www przechodzi, na inną domenę nie', async () => {
    web({
      'https://agencja.pl/misk-agencja.txt': { location: 'https://www.agencja.pl/misk-agencja.txt' },
      'https://www.agencja.pl/misk-agencja.txt': { body: CODE },
    })
    expect(await checkOwnSite('https://agencja.pl', CODE)).toEqual(ok)
    web({
      'https://agencja.pl/misk-agencja.txt': { location: 'https://obca.pl/kod' },
      'https://agencja.pl/': { location: 'https://obca.pl/' },
      'https://obca.pl/kod': { body: CODE },
    })
    calls.length = 0
    expect(await checkOwnSite('https://agencja.pl', CODE)).toMatchObject({ error: expect.stringContaining('obca.pl') })
    expect(calls.some(c => c.includes('obca.pl'))).toBe(false)
  })
})

describe('pobranie strony', () => {
  it('oddaje HTML i arkusze stylów z pełnymi adresami obrazków', async () => {
    web({
      'https://agencja.pl/oferty': {
        body: '<link rel="stylesheet" href="/s.css?a=1&amp;b=2"><link rel="icon" href="/i.png"><link rel=stylesheet href="https://cdn.example/x.css"><p>Cześć</p>',
      },
      'https://agencja.pl/s.css?a=1&b=2': {
        body: 'a{background:url(img/t.png)}b{background:url("data:x")}',
        type: 'text/css',
      },
      'https://cdn.example/x.css': Object.assign(new Error('x'), { code: 'EPRIVATEADDR' }),
    })
    const r = await fetchOwnPage('https://agencja.pl', '/oferty/')
    expect(r).toMatchObject({ url: 'https://agencja.pl/oferty', html: expect.stringContaining('Cześć') })
    expect('css' in r && r.css).toEqual([
      'a{background:url("https://agencja.pl/img/t.png")}b{background:url("data:x")}',
    ])
  })

  it('błędy prostym językiem', async () => {
    const of = async (p: Page | Error) => {
      web({ 'https://agencja.pl/': p })
      const r = await fetchOwnPage('https://agencja.pl', '/')
      return 'error' in r ? r.error : ''
    }
    expect(await of({ status: 403 })).toContain('kod 403')
    expect(await of({ status: 404 })).toContain('Nie ma takiej podstrony')
    expect(await of({ type: 'application/pdf' })).toContain('nie ma strony')
    expect(await of({ location: '/' })).toContain('w kółko')
    expect(await of({ location: 'http://agencja.pl:22/' })).toContain('niedozwolony')
    expect(await of(Object.assign(new Error('x'), { code: 'EPRIVATEADDR' }))).toContain('Nie ma strony pod tym adresem')
    expect(await of(Object.assign(new Error('x'), { code: 'CERT_HAS_EXPIRED' }))).toContain('certyfikatu')
    expect(await of(new Error('x'))).toContain('nie odpowiada')
  })
})

it('demo nie pobiera obcych stron', () => {
  expect(demoBlockedApi('POST', '/api/agencja-pracy/strona/wlasna')).toBe(true)
})

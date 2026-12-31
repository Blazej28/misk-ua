import { describe, expect, it } from 'vitest'
import {
  bySource,
  classifySource,
  ctaTarget,
  isTrackedPath,
  referrerHost,
  shiftDay,
  sumRows,
  TRAFFIC_BOT,
  trafficReportText,
  type TrafficRow,
} from '@/lib/site-traffic/core'

const own = ['mojasuperksiegowa.pl', 'misk.work']
const src = (refHost: string | null, path = '/', utmSource: string | null = null, fbclid = false) =>
  classifySource({ refHost, ownHosts: own, utmSource, path, clickIds: { fbclid } })

describe('źródło wejścia', () => {
  it('rozpoznaje Facebooka po domenie, fbclid i utm', () => {
    expect(src('m.facebook.com')).toBe('facebook')
    expect(src('l.facebook.com')).toBe('facebook')
    expect(src(null, '/', null, true)).toBe('facebook')
    expect(src('google.com', '/', 'FB')).toBe('facebook')
  })
  it('utm_source spoza listy zostaje jak przyszło', () => {
    expect(src(null, '/', 'Grupa Księgowych')).toBe('grupa_księgowych')
  })
  it('link polecający, Google, inne strony, bezpośrednie, własna domena', () => {
    expect(src(null, '/polecenie/dwpoleca')).toBe('polecenie')
    expect(src('google.pl')).toBe('google')
    expect(src('example.org')).toBe('inne_strony')
    expect(src(null)).toBe('bezposrednie')
    expect(src('mojasuperksiegowa.pl')).toBe('wewnetrzne')
    expect(src('pl.misk.work')).toBe('wewnetrzne')
  })
  it('link polecający wklejony na Facebooku liczy się jako Facebook, bez znanego serwisu jako polecenie', () => {
    expect(src('m.facebook.com', '/polecenie/dwpoleca')).toBe('facebook')
    expect(src('instagram.com', '/p/dwpoleca')).toBe('instagram')
    expect(src('mojasuperksiegowa.pl', '/polecenie/dwpoleca')).toBe('polecenie')
    expect(src('example.org', '/polecenie/dwpoleca')).toBe('polecenie')
    // Link osoby prowadzi na stronę główną z ?pol=KOD
    expect(classifySource({ refHost: null, ownHosts: own, utmSource: null, path: '/', referral: true })).toBe(
      'polecenie',
    )
    expect(
      classifySource({ refHost: 'm.facebook.com', ownHosts: own, utmSource: null, path: '/', referral: true }),
    ).toBe('facebook')
  })
  it('referrerHost bez www i odporny na śmieci', () => {
    expect(referrerHost('https://www.facebook.com/abc?x=1')).toBe('facebook.com')
    expect(referrerHost('nie-adres')).toBeNull()
    expect(referrerHost('')).toBeNull()
  })
})

describe('kliknięcia i ścieżki', () => {
  it('liczy tylko rejestrację, demo, zakładanie firmy i polecenie', () => {
    expect(ctaTarget('/register?type=office')).toBe('/register')
    expect(ctaTarget('https://mojasuperksiegowa.pl/p/ABC')).toBe('/p')
    expect(ctaTarget('/demo')).toBe('/demo')
    expect(ctaTarget('/login')).toBeNull()
    expect(ctaTarget('/registered')).toBeNull()
  })
  it('nie liczy panelu superadmina i API', () => {
    expect(isTrackedPath('/nimda/ruch')).toBe(false)
    expect(isTrackedPath('/api/x')).toBe(false)
    expect(isTrackedPath('/register')).toBe(true)
    expect(isTrackedPath('/dla-biur')).toBe(true)
  })
  it('roboty podglądu linków nie są liczone', () => {
    expect(TRAFFIC_BOT.test('facebookexternalhit/1.1')).toBe(true)
    expect(TRAFFIC_BOT.test('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) FBAN/FBIOS')).toBe(false)
  })
})

describe('sumy raportu', () => {
  const rows: TrafficRow[] = [
    { day: '2026-12-18', source: 'facebook', visitors: 10, views: 14, clickers: 3, starters: 2, signups: 1 },
    { day: '2026-12-18', source: 'bezposrednie', visitors: 4, views: 5, clickers: 1, starters: 0, signups: 0 },
    { day: '2026-12-12', source: 'facebook', visitors: 5, views: 5, clickers: 0, starters: 0, signups: 0 },
  ]
  it('dziś, 7 dni i źródła', () => {
    expect(shiftDay('2026-12-18', 6)).toBe('2026-12-12')
    expect(sumRows(rows, '2026-12-18', '2026-12-18').visitors).toBe(14)
    expect(sumRows(rows, '2026-12-12', '2026-12-18').visitors).toBe(19)
    expect(bySource(rows, '2026-12-12', '2026-12-18')[0]).toEqual([
      'facebook',
      { visitors: 15, views: 19, clickers: 3, starters: 2, signups: 1 },
    ])
    const t = trafficReportText(rows, '2026-12-18', 7)
    expect(t).toContain('Dziś: odwiedzający 14')
    expect(t).toContain('- Facebook: odwiedzający 15')
  })
})

/**
 * Ruch na stronie (superadmin → „Wejścia i rejestracje”, /nimda/ruch).
 * Plik bez zależności serwerowych: używa go skrypt na stronie, API i testy.
 */

import { APP_TIME_ZONE } from '@/lib/country'

export type TrafficKind = 'wejscie' | 'klik' | 'start' | 'rejestracja'
export const TRAFFIC_KINDS: readonly TrafficKind[] = ['wejscie', 'klik', 'start'] as const

/** Źródła w raporcie (kolejność wyświetlania). Inne wartości utm_source pokazujemy tak, jak przyszły. */
export const TRAFFIC_SOURCE_LABEL: Record<string, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  google: 'Google',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  whatsapp: 'WhatsApp',
  email: 'E-mail',
  polecenie: 'Link polecający',
  inne_strony: 'Inne strony',
  bezposrednie: 'Bezpośrednie (wpisany adres, zakładka)',
}

export const trafficSourceLabel = (s: string): string => TRAFFIC_SOURCE_LABEL[s] ?? s

/** Roboty (podglądy linków z Facebooka/WhatsAppa, wyszukiwarki, testy) – nie liczymy ich jako wejść. */
export const TRAFFIC_BOT =
  /bot|crawl|spider|slurp|facebookexternalhit|facebookcatalog|meta-externalagent|whatsapp|preview|headless|lighthouse|pingdom|uptime|curl|wget|python|axios|node-fetch|go-http|java\//i

const HOST_SOURCES: [RegExp, string][] = [
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, 'facebook'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)google\.[a-z.]+$/, 'google'],
  [/(^|\.)(bing\.com|duckduckgo\.com|yahoo\.com|ecosia\.org)$/, 'google'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'whatsapp'],
  [/(^|\.)(mail\.google\.com|outlook\.live\.com|poczta\.onet\.pl|poczta\.wp\.pl|poczta\.interia\.pl)$/, 'email'],
]

const UTM_ALIASES: Record<string, string> = {
  fb: 'facebook',
  facebook: 'facebook',
  'facebook.com': 'facebook',
  'm.facebook.com': 'facebook',
  meta: 'facebook',
  ig: 'instagram',
  instagram: 'instagram',
  google: 'google',
  linkedin: 'linkedin',
  li: 'linkedin',
  youtube: 'youtube',
  yt: 'youtube',
  tiktok: 'tiktok',
  whatsapp: 'whatsapp',
  wa: 'whatsapp',
  email: 'email',
  mail: 'email',
  newsletter: 'email',
}

/** Nazwa hosta z adresu poprzedniej strony (document.referrer), małymi literami, bez „www.”. */
export function referrerHost(referrer: string | null | undefined): string | null {
  if (!referrer) return null
  try {
    const h = new URL(referrer).hostname.toLowerCase().replace(/^www\./, '')
    return h ? h.slice(0, 100) : null
  } catch {
    return null
  }
}

/** Krótki tekst z utm_* (tylko litery, cyfry, - _ .), maks. 100 znaków. */
export function cleanUtm(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\-_.ąćęłńóśźż ]/g, '')
    .slice(0, 100)
  return t || null
}

/** Ścieżki linków polecających (/p/KOD, /polecenie/KOD). */
export const isReferralPath = (path: string) => /^\/(p|polecenie|polecaj)(\/|$)/.test(path)

/**
 * Źródło wejścia: najpierw utm_source (oznaczone posty i reklamy), potem fbclid/gclid, znany serwis, z którego ktoś
 * przyszedł (Facebook, Instagram, Google…), dopiero potem link polecający (ścieżka /p, /polecenie albo ?pol= na
 * stronie głównej) – link polecający wklejony na Facebooku liczy się jako Facebook (kampania „polecenie” w API);
 * dalej inna strona, a własna domena = „wewnetrzne” (przejście w obrębie strony).
 */
export function classifySource(input: {
  refHost: string | null
  ownHosts: string[]
  utmSource: string | null
  path: string
  clickIds?: { fbclid?: boolean; gclid?: boolean }
  /** Wejście z linku polecającego, które nie ma ścieżki polecenia (strona główna z ?pol=KOD). */
  referral?: boolean
}): string {
  const utm = cleanUtm(input.utmSource)
  if (utm) return (UTM_ALIASES[utm] ?? utm.replace(/\s+/g, '_')).slice(0, 40)
  if (input.clickIds?.fbclid) return 'facebook'
  if (input.clickIds?.gclid) return 'google'
  const host = input.refHost
  const own = input.ownHosts.map(h => h.toLowerCase().replace(/^www\./, ''))
  const isOwn = !!host && (own.some(o => host === o || host.endsWith(`.${o}`)) || host.endsWith('.vercel.app'))
  if (host && !isOwn) for (const [re, src] of HOST_SOURCES) if (re.test(host)) return src
  if (input.referral || isReferralPath(input.path)) return 'polecenie'
  if (!host) return 'bezposrednie'
  if (isOwn) return 'wewnetrzne'
  return 'inne_strony'
}

/** Domeny aplikacji (przejścia między nimi nie są nowym źródłem). */
export const OWN_HOSTS = ['mojasuperksiegowa.pl', 'misk.work', 'localhost']

/**
 * Cel kliknięcia liczonego jako „kliknął, żeby się zarejestrować”: rejestracja, link polecający, demo,
 * zakładanie firmy. null = zwykły link (nie liczymy).
 */
export function ctaTarget(href: string | null | undefined): string | null {
  if (!href) return null
  let path: string
  try {
    path = new URL(href, 'https://x.invalid').pathname
  } catch {
    return null
  }
  const m = /^\/(register|demo|zaloz-firme|p|polecenie|polecaj)(\/|$)/.exec(path)
  return m ? `/${m[1]}` : null
}

/** Strony z formularzem rejestracji (zwykła i strona dla reklam). */
export const hasRegisterForm = (path: string | null | undefined): boolean =>
  /^\/(register|start)(\/|$)/.test(path ?? '')

/** Strony, na których nie liczymy wejść (panel, superadmin, API). Reszta to strona publiczna. */
export function isTrackedPath(path: string): boolean {
  return !/^\/(nimda|api|_next|client|accountant|office|dashboard|ksiegowa|biuro|w\/|wa\/|n\/|k\/|f\/)/.test(path)
}

/** Dzień w czasie kraju aplikacji (RRRR-MM-DD). */
export function warsawDay(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: APP_TIME_ZONE }).format(d)
}

export interface TrafficRow {
  day: string
  source: string
  visitors: number
  views: number
  clickers: number
  starters: number
  signups: number
}

export interface TrafficTotals {
  visitors: number
  views: number
  clickers: number
  starters: number
  signups: number
}

export const emptyTotals = (): TrafficTotals => ({ visitors: 0, views: 0, clickers: 0, starters: 0, signups: 0 })

export function sumRows(rows: TrafficRow[], from: string, to: string): TrafficTotals {
  const t = emptyTotals()
  for (const r of rows) {
    if (r.day < from || r.day > to) continue
    t.visitors += r.visitors
    t.views += r.views
    t.clickers += r.clickers
    t.starters += r.starters
    t.signups += r.signups
  }
  return t
}

export function bySource(rows: TrafficRow[], from: string, to: string): [string, TrafficTotals][] {
  const m = new Map<string, TrafficTotals>()
  for (const r of rows) {
    if (r.day < from || r.day > to) continue
    const t = m.get(r.source) ?? emptyTotals()
    t.visitors += r.visitors
    t.views += r.views
    t.clickers += r.clickers
    t.starters += r.starters
    t.signups += r.signups
    m.set(r.source, t)
  }
  return [...m.entries()].sort((a, b) => b[1].visitors - a[1].visitors || b[1].signups - a[1].signups)
}

/** Dzień o n dni wcześniej (RRRR-MM-DD, kalendarzowo). */
export function shiftDay(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}

/** Tekst raportu (WhatsApp „SA …” i e-mail): dziś, 7 dni, 30 dni i źródła z okresu. */
export function trafficReportText(rows: TrafficRow[], today: string, days: number): string {
  const line = (label: string, t: TrafficTotals) =>
    `${label}: odwiedzający ${t.visitors} (wejść ${t.views}), kliknęli „Załóż konto”/polecenie/demo ${t.clickers}, zaczęli rejestrację ${t.starters}, zarejestrowani ${t.signups}`
  const from = shiftDay(today, days - 1)
  const src = bySource(rows, from, today)
  return [
    'Ruch na stronie (odwiedzający = osoby liczone osobno w każdym dniu; bez robotów i bez zalogowanych):',
    line('Dziś', sumRows(rows, today, today)),
    line('Wczoraj', sumRows(rows, shiftDay(today, 1), shiftDay(today, 1))),
    line('Ostatnie 7 dni', sumRows(rows, shiftDay(today, 6), today)),
    days !== 7 ? line(`Ostatnie ${days} dni`, sumRows(rows, from, today)) : '',
    `Źródła (ostatnie ${days} dni):`,
    ...(src.length
      ? src.map(
          ([s, t]) =>
            `- ${trafficSourceLabel(s)}: odwiedzający ${t.visitors}, kliknęli ${t.clickers}, zaczęli ${t.starters}, zarejestrowani ${t.signups}`,
        )
      : ['- brak wejść w tym okresie']),
  ]
    .filter(Boolean)
    .join('\n')
}

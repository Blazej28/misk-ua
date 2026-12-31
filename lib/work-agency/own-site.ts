/** Własna strona agencji poza MiSK: adres, kod potwierdzenia, zmienione teksty i dane znalezione na stronie (część czysta). */

export const VERIFY_FILE = 'misk-agencja.txt'
export const VERIFY_META = 'misk-agencja'
export const MAX_EDITS = 100
const MAX_TEXT = 2000

/** Zmiana tekstu na stronie agencji; `from` to cały tekst elementu bez zbędnych odstępów. */
export interface OwnEdit {
  path: string
  from: string
  to: string
}
export interface OwnPage {
  /** Adres po przekierowaniach */
  url: string
  html: string
  css: string[]
}

export const cleanText = (v: string) => v.replace(/\s+/g, ' ').trim()

/** www.agencja.pl i agencja.pl to ta sama strona. */
export const hostKey = (host: string) => host.toLowerCase().replace(/^www\./, '')

/** „agencja.pl/oferty” → https://agencja.pl; tylko nazwa domeny na zwykłym porcie, bez loginu. */
export function ownOrigin(v: unknown): string | null {
  const s = String(v ?? '').trim()
  if (!s) return null
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`)
    if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password) return null
    if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(u.hostname))
      return null
    return u.origin
  } catch {
    return null
  }
}

/** Adres, od którego zaczyna się podgląd: „tashir.pl/nowa-strona/” → https://tashir.pl/nowa-strona */
export function ownStart(v: unknown): string | null {
  const origin = ownOrigin(v)
  if (!origin) return null
  const s = String(v).trim()
  const path = pagePath(/^https?:/i.test(s) ? s : `https://${s}`)
  return path === '/' ? origin : origin + path
}

/** Ścieżka podstrony bez parametrów i ukośnika na końcu („/oferty/?a=1” → „/oferty”). */
export function pagePath(v: unknown): string {
  try {
    const p = new URL(String(v ?? '/') || '/', 'https://x.invalid').pathname
    return p.replace(/\/+$/, '').slice(0, 300) || '/'
  } catch {
    return '/'
  }
}

/** Zmiany z bazy albo z formularza: jedna na tekst i podstronę (ostatnia wygrywa), bez pustych i bez „na to samo”. */
export function ownEdits(v: unknown): OwnEdit[] {
  const all = new Map<string, OwnEdit>()
  for (const x of Array.isArray(v) ? v : []) {
    const e = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
    const path = pagePath(e.path)
    const from = cleanText(String(e.from ?? ''))
    const to = cleanText(String(e.to ?? ''))
    if (!from || !to || from === to || from.length > MAX_TEXT || to.length > MAX_TEXT) continue
    all.set(JSON.stringify([path, from]), { path, from, to })
  }
  return [...all.values()].slice(0, MAX_EDITS)
}

/** Czy kod potwierdzenia jest w nagłówku strony: <meta name="misk-agencja" content="kod">. */
export const hasVerifyMeta = (html: string, code: string) =>
  (html.match(/<meta\b[^>]{0,500}>/gi) ?? []).some(
    m =>
      new RegExp(`\\bname\\s*=\\s*["']?${VERIFY_META}["'\\s/>]`, 'i').test(m) &&
      /\bcontent\s*=\s*["']?([\w-]+)/i.exec(m)?.[1] === code,
  )

export const verifyMeta = (code: string) => `<meta name="${VERIFY_META}" content="${code}">`

export const verifyMessage = (origin: string, code: string) => `Dzień dobry,

proszę potwierdzić w programie MiSK, że strona ${origin} jest nasza. Wystarczy jeden z dwóch sposobów:

1. Plik ${origin}/${VERIFY_FILE} z jedną linią:
${code}

2. Albo ten wpis w nagłówku strony głównej (między <head> a </head>):
${verifyMeta(code)}

Kod nie jest tajny i niczego na stronie nie zmienia.

Dziękuję`

/** Lista zmian dla osoby, która prowadzi stronę. */
export function editsMessage(origin: string, edits: OwnEdit[]): string {
  const paths = [...new Set(edits.map(e => e.path))]
  return `Dzień dobry,

proszę zmienić na stałe te teksty na naszej stronie:

${paths
  .map(p =>
    [
      `Podstrona: ${origin}${p}`,
      ...edits.filter(e => e.path === p).map((e, i) => `${i + 1}. Jest: ${e.from}\n   Ma być: ${e.to}`),
    ].join('\n'),
  )
  .join('\n\n')}

Dziękuję`
}

/** Skrypt na podstrony, na których nie ma fragmentu z ofertami: tylko podmienia teksty i pola. */
export const scriptOnly = (origin: string, slug: string) =>
  `<script src="${origin}/agencja.js" data-agencja="${slug}" async></script>`

/** Telefon i e-mail z odnośników, a gdy ich nie ma, z tekstu strony. */
export function findContact(links: string[], text: string): { phone: string | null; email: string | null } {
  const from = (scheme: string) => {
    const l = links.find(x => x.toLowerCase().startsWith(scheme))
    if (!l) return null
    try {
      return decodeURIComponent(l.slice(scheme.length).split('?')[0]).trim() || null
    } catch {
      return null
    }
  }
  return {
    phone:
      from('tel:') ??
      /(?:\+?38[\s-]?)?(?<!\d)\(?0\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}(?!\d)/.exec(text)?.[0].trim() ??
      null,
    email: from('mailto:') ?? /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,4}/.exec(text)?.[0] ?? null,
  }
}

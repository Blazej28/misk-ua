/** Wspólne narzędzia tekstowe do dopasowania operacji z wyciągu do faktur (bez dostępu do bazy). */

import { round2 } from '@/lib/utils'

/**
 * Pamięta wynik dla tekstu. Lista operacji porównuje każdą z każdą fakturą, więc te same numery i nazwy były liczone
 * setki tysięcy razy (3 s pracy serwera przy 3000 faktur). Pamięć jest czyszczona, gdy urośnie.
 */
export function remember<R>(calc: (s: string) => R, max = 20_000): (s: string | null | undefined) => R {
  const seen = new Map<string, R>()
  return s => {
    const key = s ?? ''
    let r = seen.get(key)
    if (r === undefined) {
      if (seen.size >= max) seen.clear()
      seen.set(key, (r = calc(key)))
    }
    return r
  }
}

export const compact = remember(s => s.toUpperCase().replace(/[^A-Z0-9]/g, ''))
/** Numer KSeF bez myślników: NIP, data, 12 znaków, suma kontrolna (na wyciągu bywa złamany spacjami). */
const KSEF_COMPACT = /\d{10}20\d{6}[0-9A-F]{14}/

/** Czy tytuł przelewu wskazuje tę fakturę numerem KSeF ('this'), inną ('other'), czy nie ma w nim numeru KSeF (null). */
export function ksefInTitle(title: string | null | undefined, ksefNumber: string | null | undefined) {
  const t = compact(title)
  const k = compact(ksefNumber)
  if (k.length >= 32 && t.includes(k)) return 'this' as const
  return k && KSEF_COMPACT.test(t) ? ('other' as const) : null
}

export const words = remember(
  (s): ReadonlySet<string> =>
    new Set(
      s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/ł/g, 'l')
        .split(/[^a-z0-9]+/)
        .filter(
          w =>
            w.length > 2 &&
            ![
              'sp',
              'z',
              'o',
              'oo',
              'spolka',
              'sa',
              'sc',
              'ul',
              'firma',
              'pphu',
              'phu',
              'fhu',
              'jawna',
              'komandytowa',
              'ograniczona',
              'odpowiedzialnoscia',
              'akcyjna',
              'oddzial',
              'polsce',
            ].includes(w),
        ),
    ),
)

/** Ciąg w tytule, nie sklejony z dalszymi/wcześniejszymi cyframi (FV1 ≠ FV12). */
export function containsToken(hay: string, needle: string) {
  let i = hay.indexOf(needle)
  while (i >= 0) {
    const before = hay[i - 1] ?? ''
    const after = hay[i + needle.length] ?? ''
    if (!(/\d/.test(after) && /\d$/.test(needle)) && !(/\d/.test(before) && /^\d/.test(needle))) return true
    i = hay.indexOf(needle, i + 1)
  }
  return false
}

/** Polska odmiana po liczebniku: 1 wydatek, 2 wydatki, 5 wydatków, 22 wydatki. */
export function plural(n: number, one: string, few: string, many: string) {
  if (n === 1) return one
  const d = n % 10
  const t = n % 100
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many
}

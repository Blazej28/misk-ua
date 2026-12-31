import { safeInternalHref, type MiskaScreen } from './assistant-actions-core'

/**
 * Ekran, na którym osoba jest teraz (MISK Brain 360, pkt 13 „Context Awareness”). Okno czatu wysyła samą ścieżkę
 * (bez parametrów i bez treści ekranu); nazwę bierzemy z listy ekranów z menu tej osoby, więc MiSKa nie dostaje
 * niczego, czego ta osoba nie widzi. Pytania „co tutaj wpisać?”, „co robi ten przycisk?” dotyczą wtedy tego ekranu.
 */
export interface CurrentScreen {
  path: string
  title: string | null
}

export function currentScreen(raw: unknown, screens: readonly MiskaScreen[]): CurrentScreen | null {
  const href = safeInternalHref(raw)
  if (!href) return null
  const path = href.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  if (!/^\/[\w\-/.[\]]*$/.test(path) || path.length > 200) return null
  const match = [...screens]
    .map(s => ({ s, base: s.href.split('?')[0].replace(/\/+$/, '') || '/' }))
    .filter(({ base }) => base === path || (base !== '/' && path.startsWith(`${base}/`)))
    .sort((a, b) => b.base.length - a.base.length)[0]
  return { path, title: match ? match.s.title.replace(/[<>\u0000-\u001f]/g, '').slice(0, 80) : null }
}

/** Tekst do słów wyszukiwania w opisie aplikacji (nazwa ekranu + ścieżka). */
export function screenQuery(s: CurrentScreen | null): string {
  if (!s) return ''
  return `${s.title ?? ''} ${s.path.replace(/[/\-[\]]+/g, ' ')}`.trim()
}

/** Zdanie do instrukcji MiSKi. */
export function currentScreenNote(s: CurrentScreen | null): string {
  if (!s) return ''
  const name = s.title ? `„${s.title}” (${s.path})` : s.path
  return `\n\nOsoba ma teraz otwarty ekran ${name}. Pytania „co tutaj…”, „ten ekran”, „to pole”, „ten przycisk” odnoś do tego ekranu i odpowiadaj z jego opisu w <wiedza_o_aplikacji_fragmenty> (gdy go nie ma – doczytaj narzędziem instrukcja_aplikacji). Nie widzisz zawartości ekranu ani wpisanych danych – gdy są potrzebne, poproś o nie albo sprawdź narzędziem.`
}

/**
 * Języki interfejsu MiSKA.
 *
 * Program jest pisany po polsku, a tłumaczenie działa na gotowej stronie: każdy napis
 * (tekst, placeholder, podpowiedź) szukamy w słowniku „polski → wybrany język”.
 * Dokumenty (faktury, wydruki) oznaczone `data-no-i18n` zostają nietknięte.
 */

export const UI_LANGUAGES = [
  { code: 'pl', label: 'Polski', short: 'PL' },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'de', label: 'Deutsch', short: 'DE' },
  { code: 'ru', label: 'Русский', short: 'RU' },
] as const

export type UiLanguage = (typeof UI_LANGUAGES)[number]['code']
export type TargetLanguage = Exclude<UiLanguage, 'pl'>

export const LANG_COOKIE = 'msk_lang'
export const LANG_STORAGE = 'msk-lang'

export function cleanUiLanguage(v: unknown): UiLanguage {
  return v === 'en' || v === 'de' || v === 'ru' ? v : 'pl'
}

export function isTargetLanguage(v: unknown): v is TargetLanguage {
  return v === 'en' || v === 'de' || v === 'ru'
}

/**
 * Dzieli napis na: znaki z przodu, „rdzeń” do tłumaczenia i znaki z tyłu,
 * np. „ Konta bankowe (” → [' ', 'Konta bankowe', ' (']. Rdzeń zaczyna się i kończy literą,
 * dzięki czemu „Zapisz”, „Zapisz.” i „Zapisz:” mają jedno tłumaczenie.
 */
export function splitText(s: string): [string, string, string] | null {
  const m = s.match(/^([\s\p{P}\p{S}\d]*?)(\p{L}[\s\S]*\p{L}|\p{L})([\s\p{P}\p{S}\d]*)$/u)
  if (!m) return null
  return [m[1], m[2], m[3]]
}

/** Klucz słownika: rdzeń napisu z pojedynczymi spacjami. */
export function textKey(s: string): string | null {
  const parts = splitText(s)
  if (!parts) return null
  const key = parts[1].replace(/\s+/g, ' ')
  // Pojedyncze litery i skróty bez samogłosek (np. „zł”, „PLN”) zostawiamy
  if (key.length < 2) return null
  return key
}

export type Dict = Record<string, string>

/**
 * Tłumaczy napis zachowując znaki dookoła; zwraca null, gdy nie ma tłumaczenia.
 * `onMissing` dostaje klucz, którego brakuje w słowniku (do dociągnięcia z serwera).
 */
export function translateText(s: string, dict: Dict, onMissing?: (key: string) => void): string | null {
  const parts = splitText(s)
  if (!parts) return null
  const key = parts[1].replace(/\s+/g, ' ')
  if (key.length < 2) return null
  const tr = dict[key]
  if (tr === undefined) {
    onMissing?.(key)
    return null
  }
  if (!tr || tr === key) return null
  return parts[0] + tr + parts[2]
}

/** Czy napis wygląda na tekst do tłumaczenia (ma polskie litery albo zwykłe słowa). */
export function looksTranslatable(key: string): boolean {
  if (!/\p{L}{2}/u.test(key)) return false
  if (/^[\w.+-]+@[\w-]+\.[\w.]+$/.test(key)) return false // e-mail
  if (/^https?:\/\//.test(key)) return false
  return true
}

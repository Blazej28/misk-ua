/**
 * MiSK Україна: do wyboru tylko ukraiński (domyślny), rosyjski i angielski.
 * Polski i niemiecki są w tej wersji wyłączone (polski zostaje tylko jako język źródłowy napisów).
 */
export const ENABLED_UI_LANGUAGES = ['uk', 'ru', 'en'] as const satisfies readonly UiLanguage[]

export const DEFAULT_UI_LANGUAGE = 'uk' satisfies UiLanguage
/**
 * Języki interfejsu MiSKa.
 *
 * Program jest pisany po polsku, a tłumaczenie działa na gotowej stronie: każdy napis
 * (tekst, placeholder, podpowiedź) szukamy w słowniku „polski → wybrany język”.
 * Dokumenty (faktury, wydruki) oznaczone `data-no-i18n` zostają nietknięte.
 */

/** Wszystkie języki, które zna mechanizm tłumaczenia ('pl' = język źródłowy programu). */
export const ALL_UI_LANGUAGES = [
  { code: 'pl', label: 'Polski', short: 'PL' },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'de', label: 'Deutsch', short: 'DE' },
  { code: 'ru', label: 'Русский', short: 'RU' },
  { code: 'uk', label: 'Українська', short: 'UA' },
] as const

export type UiLanguage = (typeof ALL_UI_LANGUAGES)[number]['code']
/** Języki do wyboru w tej wersji. */
export const UI_LANGUAGES = ENABLED_UI_LANGUAGES.map(code => ALL_UI_LANGUAGES.find(l => l.code === code)!)

export type TargetLanguage = Exclude<UiLanguage, 'pl'>

export const LANG_COOKIE = 'msk_lang'
export const LANG_STORAGE = 'msk-lang'

export function cleanUiLanguage(v: unknown): UiLanguage {
  return (ENABLED_UI_LANGUAGES as readonly unknown[]).includes(v) ? (v as UiLanguage) : DEFAULT_UI_LANGUAGE
}

export function isTargetLanguage(v: unknown): v is TargetLanguage {
  return v === 'en' || v === 'de' || v === 'ru' || v === 'uk'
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

/** Liczby w środku napisu (np. „Masz 3 nowe”, „1 234,56”) — w słowniku jako {n}. */
export const NUM_RE = /\d+(?:[., ]\d+|\s\d{3}(?!\d))*/g

/** Klucz szablonu: rdzeń z liczbami zamienionymi na {n} (null, gdy rdzeń nie ma liczb). */
export function templateKeyOf(core: string): string | null {
  return /\d/.test(core) ? core.replace(NUM_RE, '{n}') : null
}

/** Napisy sklejone z nazwą („Zwiń: Do zapłaty”): w słowniku jest wzór z {x}, a nazwę tłumaczymy osobno. */
const NAMED = [
  'Zwiń: {x}',
  'Więcej: {x}',
  'Zmień skrót: {x}',
  '{x} w moim menu',
  '{x} w menu firmy',
  '{x} (szacunek',
  '{x} (podpowiedź – ołówek albo prawy klik zmienia skrót',
]

function translateNamed(key: string, dict: Dict): string | null {
  for (const pattern of NAMED) {
    const [before, after] = pattern.split('{x}')
    if (key.length <= before.length + after.length || !key.startsWith(before) || !key.endsWith(after)) continue
    const tpl = dict[pattern]
    const name = key.slice(before.length, key.length - after.length)
    if (!tpl) return null
    return tpl.replace('{x}', () => translateText(name, dict) ?? name)
  }
  return null
}

/**
 * Tłumaczy napis zachowując znaki dookoła; zwraca null, gdy nie ma tłumaczenia.
 * `onMissing` dostaje klucz, którego brakuje w słowniku (do dociągnięcia z serwera).
 */
export function translateText(s: string, dict: Dict, onMissing?: (key: string) => void): string | null {
  const parts = splitText(s)
  if (!parts) return null
  const key = parts[1].replace(/\s+/g, ' ')
  if (key.length < 2) return null
  let tr = dict[key]
  if (tr === undefined) {
    // Szablon z liczbami: „Masz 3 nowe wiadomości” → „Masz {n} nowe wiadomości”
    const tpl = templateKeyOf(key)
    const tplTr = tpl ? dict[tpl] : undefined
    if (tpl && tplTr !== undefined) {
      const nums = key.match(NUM_RE) ?? []
      let i = 0
      tr = tplTr.replace(/\{n\}/g, () => nums[i++] ?? '')
    } else {
      const named = translateNamed(key, dict)
      if (named === null) {
        onMissing?.(tpl ?? key)
        return null
      }
      tr = named
    }
  }
  if (!tr || tr === key) return null
  return parts[0] + tr + parts[2]
}

/** Czy napis wygląda na tekst do tłumaczenia (ma polskie litery albo zwykłe słowa). */
export function looksTranslatable(key: string): boolean {
  if (!/\p{L}{2}/u.test(key)) return false
  // MiSK Україна: napisy już po ukraińsku/rosyjsku (cyrylica bez liter łacińskich) nie są tłumaczone z polskiego
  if (/\p{Script=Cyrillic}/u.test(key) && !/[a-z]/i.test(key)) return false
  if (/^[\w.+-]+@[\w-]+\.[\w.]+$/.test(key)) return false // e-mail
  if (/^https?:\/\//.test(key)) return false
  return true
}

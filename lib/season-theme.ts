/**
 * Motywy sezonowe MiSK: dekoracje przy logo, padające płatki.
 *
 * Superadmin wybiera w /nimda/motywy (system_settings.season_theme):
 *  - 'auto' (domyślnie) – motyw z kalendarza: Święta 11–31 grudnia, Wielkanoc od Niedzieli Palmowej
 *    do Poniedziałku Wielkanocnego (data ruchoma); wiosna i lato tylko ręcznie,
 *  - konkretny motyw – włączony na stałe, aż superadmin zmieni,
 *  - 'off' – żadnych dekoracji.
 *
 * Przeglądarka sprawdza datę sama, więc motyw nie „zamarza” w buildzie i wyłącza się bez wdrożenia.
 */
export type SeasonTheme = 'swieta' | 'wielkanoc' | 'wiosna' | 'lato'
export type SeasonMode = 'auto' | 'off' | SeasonTheme

export const SEASON_SETTING_KEY = 'season_theme'

export const SEASON_THEMES: { key: SeasonTheme; label: string; desc: string }[] = [
  {
    key: 'swieta',
    label: 'Święta',
    desc: 'Kolorowe migające lampki nad logo, padający śnieg',
  },
  { key: 'wielkanoc', label: 'Wielkanoc', desc: 'Kurczaczek i pisanki przy logo, padające pastelowe płatki' },
  { key: 'wiosna', label: 'Wiosna', desc: 'Kwiatki przy logo, padające płatki kwiatów' },
  { key: 'lato', label: 'Lato', desc: 'Słoneczko przy logo' },
]

export const SEASON_LABEL: Record<SeasonTheme, string> = Object.fromEntries(
  SEASON_THEMES.map(t => [t.key, t.label]),
) as Record<SeasonTheme, string>

/** Okres świąteczny w trybie automatycznym (włącznie). */
export const SWIETA_OD = { miesiac: 12, dzien: 11 }
export const SWIETA_DO = { miesiac: 12, dzien: 31 }

export function parseSeasonMode(v: unknown): SeasonMode {
  return v === 'off' || v === 'swieta' || v === 'wielkanoc' || v === 'wiosna' || v === 'lato' ? v : 'auto'
}

/** Niedziela Wielkanocna (kalendarz gregoriański, algorytm Meeusa/Jonesa/Butchera). */
export function easterSunday(year: number): Date {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(year, month - 1, day)
}

const dayKey = (d: Date) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

export function isChristmasSeason(d: Date = new Date()): boolean {
  const key = (d.getMonth() + 1) * 100 + d.getDate()
  return key >= SWIETA_OD.miesiac * 100 + SWIETA_OD.dzien && key <= SWIETA_DO.miesiac * 100 + SWIETA_DO.dzien
}

/** Wielkanoc: od Niedzieli Palmowej (7 dni przed) do Poniedziałku Wielkanocnego. */
export function isEasterSeason(d: Date = new Date()): boolean {
  const easter = easterSunday(d.getFullYear())
  const k = dayKey(d)
  return k >= dayKey(addDays(easter, -7)) && k <= dayKey(addDays(easter, 1))
}

/** Motyw z kalendarza (tryb „Automatycznie”). */
export function autoSeason(d: Date = new Date()): SeasonTheme | null {
  if (isChristmasSeason(d)) return 'swieta'
  if (isEasterSeason(d)) return 'wielkanoc'
  return null
}

export function resolveSeason(mode: SeasonMode, d: Date = new Date()): SeasonTheme | null {
  if (mode === 'off') return null
  if (mode === 'auto') return autoSeason(d)
  return mode
}

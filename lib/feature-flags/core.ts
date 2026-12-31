/**
 * Przełączniki nowych widoków (od 22.12.2026) – jedno miejsce dla wszystkich flag.
 *
 * Dwie warstwy:
 *  1. tryb globalny (superadmin, /nimda/nowy-uklad, system_settings.feature_flags) – ma pierwszeństwo:
 *     'off'   – wyłączone u wszystkich, także u osób, które włączyły (awaryjny wyłącznik),
 *     'pilot' – przełącznik widzą superadmin, konta demo i osoby z listy pilotażu; u pozostałych nic się nie zmienia,
 *     'optin' – przełącznik widzi każdy, domyślnie wyłączone,
 *     'on'    – domyślnie włączone, każdy może wrócić do poprzedniego widoku,
 *  2. wybór osoby (user_feature_prefs) – działa na każdym urządzeniu.
 *
 * Flaga zmienia tylko wygląd: te same dane, adresy i uprawnienia. Nie wolno od niej uzależniać poprawek
 * bezpieczeństwa ani zasad liczenia. Sprawdzanie: serwer – featureOn() z ./server, przeglądarka – useFeature().
 */
export const FEATURE_FLAGS = ['workspace_v2', 'office_billing_v2'] as const
export type FeatureFlag = (typeof FEATURE_FLAGS)[number]

export const FEATURE_MODES = ['off', 'pilot', 'optin', 'on'] as const
export type FeatureMode = (typeof FEATURE_MODES)[number]

export interface FlagSetting {
  mode: FeatureMode
  /** E-maile osób z pilotażu (małe litery) */
  pilots: string[]
}
export type FlagSettings = Record<FeatureFlag, FlagSetting>

export interface FlagInfo {
  label: string
  /** Nazwy dwóch stanów w przełączniku */
  onLabel: string
  offLabel: string
  desc: string
  /** Tryb, gdy superadmin nic jeszcze nie zapisał */
  defaultMode: FeatureMode
  /** Czy konto demo ma nowy widok od razu włączony */
  demoDefault: boolean
}

export const FLAG_INFO: Record<FeatureFlag, FlagInfo> = {
  workspace_v2: {
    label: 'Nowy układ programu',
    onLabel: 'Nowy układ',
    offLabel: 'Klasyczny układ',
    desc: 'Nowe menu, ekran „Dziś” i dolny pasek na telefonie. Te same dane, ekrany i uprawnienia.',
    defaultMode: 'pilot',
    demoDefault: true,
  },
  office_billing_v2: {
    label: 'Specyfikacja faktury biura',
    onLabel: 'Nowy widok',
    offLabel: 'Dotychczasowy widok',
    desc: 'Fakturowanie biura → „Specyfikacja”: pakiet, nadwyżka, godziny i dowody przy każdej pozycji, zanim powstanie szkic faktury.',
    defaultMode: 'pilot',
    demoDefault: false,
  },
}

export const FEATURE_FLAGS_KEY = 'feature_flags'

export const isFeatureFlag = (v: unknown): v is FeatureFlag => FEATURE_FLAGS.includes(v as FeatureFlag)

/** Ustawienie z bazy (tekst JSON albo nic); nieznany tryb = domyślny z FLAG_INFO. */
export function parseFlagSettings(raw: unknown): FlagSettings {
  let v: unknown = raw
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw)
    } catch {
      v = null
    }
  }
  const all = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  return Object.fromEntries(
    FEATURE_FLAGS.map(flag => {
      const f = (all[flag] && typeof all[flag] === 'object' ? all[flag] : {}) as Record<string, unknown>
      const mode = FEATURE_MODES.includes(f.mode as FeatureMode) ? (f.mode as FeatureMode) : FLAG_INFO[flag].defaultMode
      return [flag, { mode, pilots: parsePilots(Array.isArray(f.pilots) ? f.pilots.join('\n') : '') }]
    }),
  ) as FlagSettings
}

/** Lista pilotażu wpisana ręcznie: e-maile rozdzielone przecinkiem, spacją albo nową linią. */
export function parsePilots(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/[\s,;]+/)
        .filter(e => /^[^@]+@[^@]+$/.test(e)),
    ),
  ]
}

export interface FlagUser {
  email: string
  role: string
  is_demo?: boolean
}
export interface FlagState {
  on: boolean
  /** Czy ta osoba widzi przełącznik */
  canSwitch: boolean
}
export type FlagStates = Record<FeatureFlag, FlagState>
export type FlagPrefs = Partial<Record<FeatureFlag, boolean>>

const OFF: FlagState = { on: false, canSwitch: false }
export const allFlagsOff = (): FlagStates => Object.fromEntries(FEATURE_FLAGS.map(f => [f, { ...OFF }])) as FlagStates

export function resolveFlag(flag: FeatureFlag, setting: FlagSetting, user: FlagUser, pref?: boolean): FlagState {
  if (setting.mode === 'off') return { ...OFF }
  const pilot = user.role === 'super_admin' || !!user.is_demo || setting.pilots.includes(user.email.toLowerCase())
  if (setting.mode === 'pilot' && !pilot) return { ...OFF }
  const byDefault = setting.mode === 'on' || (!!user.is_demo && FLAG_INFO[flag].demoDefault)
  return { on: pref ?? byDefault, canSwitch: true }
}

export function resolveFlags(settings: FlagSettings, user: FlagUser, prefs: FlagPrefs): FlagStates {
  return Object.fromEntries(FEATURE_FLAGS.map(f => [f, resolveFlag(f, settings[f], user, prefs[f])])) as FlagStates
}

export const sameFlags = (a?: FlagStates, b?: FlagStates) =>
  FEATURE_FLAGS.every(f => a?.[f]?.on === b?.[f]?.on && a?.[f]?.canSwitch === b?.[f]?.canSwitch)

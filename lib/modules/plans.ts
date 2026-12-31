import { MODULE_KEYS, type ModuleKey } from '@/lib/modules'

/**
 * W których pakietach moduł jest w cenie i czy można go dokupić do darmowego pakietu Start.
 * Domyślny podział jest tutaj, a superadmin zmienia go w /nimda/moduly-w-pakietach
 * (system_settings.module_plans – zapisujemy tylko moduły ustawione inaczej niż domyślnie).
 * Czyste funkcje, bez bazy: testy tests/moduly-w-pakietach.test.ts. Odczyt i zapis: plans-server.ts.
 */
export const MODULE_PLANS_KEY = 'module_plans'

/** Pakiety w kolejności cennika. „Własna księgowa” ma zawsze to samo co Premium. */
export const PLAN_PACKAGES = [
  { code: 'start', name: 'Start' },
  { code: 'firma', name: 'Firma' },
  { code: 'firma_plus', name: 'Mały biznes' },
  { code: 'mala_spolka', name: 'Mała spółka' },
  { code: 'firma_pro', name: 'Premium' },
] as const
export type PlanCode = (typeof PLAN_PACKAGES)[number]['code']
export const PLAN_CODES: readonly PlanCode[] = PLAN_PACKAGES.map(p => p.code)
const START: PlanCode = 'start'

export interface ModulePlan {
  /** Pakiety, w których moduł jest w cenie. */
  included: PlanCode[]
  /** Firma w pakiecie Start (0 zł) może kupić sam ten moduł. Bez tego potrzebuje wyższego pakietu. */
  solo: boolean
}
/** Kadry, WhatsApp i Zestawienia są tylko częścią pakietu: nie ma ich w tej mapie. */
export type ModulePlans = Partial<Record<ModuleKey, ModulePlan>>

/** Tylko jako część pakietu, nie sprzedajemy osobno. Wersja UA: pakietów jeszcze nie ma, więc lista jest pusta. */
export const PACKAGE_ONLY: readonly ModuleKey[] = []
export const PLAN_MODULE_KEYS: readonly ModuleKey[] = MODULE_KEYS.filter(k => !PACKAGE_ONLY.includes(k))

/** Podział z ustawień: moduły zapisane przez superadmina, a reszta domyślnie. Błędne wpisy pomijamy. */
export function resolveModulePlans(defaults: ModulePlans, setting: unknown): ModulePlans {
  let raw = setting
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw)
    } catch {
      raw = null
    }
  }
  const saved = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return Object.fromEntries(PLAN_MODULE_KEYS.map(k => [k, cleanModulePlan(saved[k]) ?? defaults[k]]))
}

export function cleanModulePlan(v: unknown): ModulePlan | null {
  if (!v || typeof v !== 'object') return null
  const { included, solo } = v as Record<string, unknown>
  if (!Array.isArray(included) || typeof solo !== 'boolean') return null
  if (!included.every(c => (PLAN_CODES as readonly unknown[]).includes(c))) return null
  return { included: PLAN_CODES.filter(c => included.includes(c)), solo }
}

export const samePlan = (a: ModulePlan, b: ModulePlan) => a.solo === b.solo && a.included.join() === b.included.join()

/** Co zapisać w ustawieniach: tylko moduły ustawione inaczej niż domyślnie. */
export function planOverrides(defaults: ModulePlans, plans: ModulePlans): ModulePlans {
  return Object.fromEntries(
    PLAN_MODULE_KEYS.flatMap(k => (plans[k] && !samePlan(plans[k], defaults[k]!) ? [[k, plans[k]]] : [])),
  )
}

const column = (packageCode: string) => (packageCode === 'wlasna_ksiegowa' ? 'firma_pro' : packageCode)

export function isIncluded(plan: ModulePlan, packageCode: string): boolean {
  return (plan.included as string[]).includes(column(packageCode))
}

export const isFreeEverywhere = (plan: ModulePlan) => plan.included.length === PLAN_CODES.length

/** Modułu nie da się dokupić w tym pakiecie: trzeba wybrać wyższy (dotyczy tylko darmowego Startu). */
export function needsHigherPackage(key: string, packageCode: string, plans: ModulePlans): boolean {
  const plan = plans[key as ModuleKey]
  return !!plan && packageCode === START && !plan.solo && !isIncluded(plan, START)
}

/** Podpis „w cenie …”. Nazwy pakietów osobno, gdy nie tworzą ciągu „od pakietu X w górę” (osobny napis do tłumaczenia). */
export function includedLabel(plan: ModulePlan): { text: string; packages: string | null } | null {
  if (isFreeEverywhere(plan)) return null
  if (!plan.included.length) return { text: 'Płatny w każdym pakiecie', packages: null }
  const first = PLAN_CODES.indexOf(plan.included[0])
  const { name } = PLAN_PACKAGES[first]
  if (plan.included.length === PLAN_CODES.length - first)
    return {
      text: first === PLAN_CODES.length - 1 ? `W cenie pakietu ${name}` : `W cenie od pakietu ${name}`,
      packages: null,
    }
  return {
    text: 'W cenie pakietów:',
    packages: PLAN_PACKAGES.filter(p => plan.included.includes(p.code))
      .map(p => p.name)
      .join(', '),
  }
}

import { isModuleKey, type ModuleKey } from '@/lib/modules'
import { codeMatches } from '@/lib/onboarding/upcoming'
import { INDUSTRY_MODULES, industryFromPkd } from '@/lib/onboarding/rules'

/**
 * Moduły polecane firmie według kodów PKD (Ustawienia programu → „Polecane dla Twojej firmy”).
 * Najpierw moduły pasujące do głównego kodu, potem typowe dla branży głównego kodu, na końcu pasujące do
 * pozostałych kodów (firmy wpisują ich dziesiątki „na zapas”, więc liczą się najmniej). Plik czysty (bez bazy).
 */

/** Początki kodów PKD, dla których moduł jest szczególnie przydatny. */
const MODULE_PKD: Record<string, readonly string[]> = {
  recipes: ['56', '10.71', '10.89'],
  passes: ['93.13', '93.11', '96.02', '96.04', '96.22', '96.23', '85.51', '85.52'],
  rentals: ['68.20', '68.32'],
  equipment_rental: ['77.1', '77.2', '77.3', '43.99'],
  fuel_cards: ['49', '52.29', '53'],
  vehicles: ['49', '53'],
  service_orders: ['45.20', '45.40', '95', '33.1', '43.22'],
  tire_storage: ['45.20', '45.31', '45.32', '46.72', '47.82', '95.31'],
  vehicle_history: ['45.20', '95.31'],
  bookings: ['96.02', '96.04', '96.21', '96.22', '96.23', '86', '45.20', '95.31'],
  job_time: ['62', '69', '70', '71', '73', '74'],
  complaints: ['47', '95'],
  warehouse: ['46', '47'],
  cash_register: ['47', '56', '96.02', '96.21'],
  hr: ['78', '80', '81'],
  legalization: ['78'],
  work_agency: ['78'],
  site_workers: ['41', '42', '43'],
}

/** Najwyżej tyle modułów w sekcji „Polecane”: ma być krótka, reszta jest na liście pod spodem. */
export const MAX_RECOMMENDED = 8

export interface RecommendedModule {
  key: ModuleKey
  /** Kod PKD, z którego wynika polecenie */
  code: string
}

export function recommendModules(main: string | null | undefined, codes: readonly string[] = []): RecommendedModule[] {
  const all = [main, ...codes].filter((c): c is string => !!c && /\d/.test(c))
  // Bez głównego kodu punktem wyjścia jest pierwszy znany kod
  const first = all[0]
  if (!first) return []
  const specific = (code: string) =>
    Object.entries(MODULE_PKD)
      .filter(([, prefixes]) => prefixes.some(p => codeMatches(code, p)))
      .map(([key]) => ({ key, code }))
  const industry = industryFromPkd(first)
  const unique = (list: { key: string; code: string }[], skip: RecommendedModule[] = []) =>
    list.filter(
      (r, i): r is RecommendedModule =>
        isModuleKey(r.key) && !skip.some(s => s.key === r.key) && list.findIndex(x => x.key === r.key) === i,
    )
  const primary = unique([
    ...specific(first),
    ...(industry ? INDUSTRY_MODULES[industry] : []).map(key => ({ key, code: first })),
  ])
  const others = unique(all.slice(1).flatMap(specific), primary)
  // Długa lista branży nie wypycha modułów z pozostałych kodów: zostają dla nich co najmniej dwa miejsca
  const room = MAX_RECOMMENDED - Math.min(2, others.length)
  return [...primary.slice(0, room), ...others].slice(0, MAX_RECOMMENDED)
}

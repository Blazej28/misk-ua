import { MODULES, moduleForPath, type ModuleKey } from '@/lib/modules'
import { round2 } from '@/lib/utils'

/**
 * Użycie i zużycie modułów (Panel superadmina → „Użycie modułów”): liczone z danych, które program już
 * zbiera – dzienne sumy wejść i czasu na ekranach (user_activity_daily) oraz tokeny AI (ai_assistant_usage,
 * ai_token_usage). Nic nowego o osobach nie zapisujemy: ekran → moduł robi moduleForPath, funkcja AI → moduł
 * robi AI_SOURCE_MODULE. Na tej podstawie propozycja ceny modułu – tylko punkt wyjścia do decyzji.
 */

/** Wiersz „Rdzeń”: ekrany i funkcje AI, których nie da się wyłączyć (faktury, KSeF, dokumenty, bank…). */
export const CORE_KEY = 'core' as const
export type UsageKey = ModuleKey | typeof CORE_KEY

/** Funkcja AI (ai_token_usage.source) → moduł; czego tu nie ma, liczy się do rdzenia. */
const AI_SOURCE_PREFIX: [string, ModuleKey][] = [
  ['offers', 'offers'],
  ['vehicles', 'vehicles'],
  ['leases', 'leases'],
  ['contracts', 'contracts'],
  ['hr', 'hr'],
  ['tire', 'tire_storage'],
  ['bookings', 'bookings'],
  ['whatsapp', 'whatsapp'],
  ['miska', 'si_msk'],
  ['warehouse', 'warehouse'],
]

export function moduleForAiSource(source: string | null | undefined): UsageKey {
  const s = (source ?? '').toLowerCase()
  for (const [prefix, key] of AI_SOURCE_PREFIX)
    if (s === prefix || s.startsWith(`${prefix}-`) || s.startsWith(`${prefix}_`)) return key
  return CORE_KEY
}

export function usageKeyForPath(path: string): UsageKey {
  return moduleForPath(path) ?? CORE_KEY
}

export interface ActivityInput {
  user_id: string
  company_id: string | null
  path: string
  tab: string
  visits: number
  seconds: number
}

export interface AiInput {
  company_id: string | null
  /** null = rozmowa z MiSKą (ai_assistant_usage) */
  source: string | null
  tokens: number
  pln: number
}

export interface CompanyInput {
  id: string
  is_demo: boolean
  disabled_modules: string[]
}

export interface ModuleUsageRow {
  key: UsageKey
  label: string
  /** Firmy (bez demo), które mają moduł włączony */
  enabled_companies: number
  /** Firmy, w których ktoś choć raz wszedł na ekran modułu */
  active_companies: number
  active_users: number
  visits: number
  hours: number
  /** Udział w czasie spędzonym w programie (0–1) */
  time_share: number
  ai_tokens: number
  ai_pln: number
  /** Koszty wspólne (serwery, baza, inne) przypisane według udziału w czasie */
  shared_pln: number
  /** AI + koszty wspólne */
  cost_pln: number
  /** Koszt na aktywną firmę w miesiącu; null, gdy nikt nie używał */
  cost_per_company: number | null
}

export interface ModuleUsageResult {
  companies: number
  total_hours: number
  pool_pln: number
  rows: ModuleUsageRow[]
}

const r2 = round2

export function buildModuleUsage(input: {
  companies: CompanyInput[]
  activity: ActivityInput[]
  ai: AiInput[]
  /** Koszty wspólne miesiąca do podziału (Koszt własny MiSK → pool_pln) */
  pool_pln: number
}): ModuleUsageResult {
  const real = new Map(input.companies.filter(c => !c.is_demo).map(c => [c.id, c]))
  const keys: UsageKey[] = [CORE_KEY, ...MODULES.map(m => m.key)]
  const acc = new Map(
    keys.map(k => [
      k,
      { companies: new Set<string>(), users: new Set<string>(), visits: 0, seconds: 0, tokens: 0, ai_pln: 0 },
    ]),
  )
  let totalSeconds = 0
  for (const r of input.activity) {
    if (!r.company_id || !real.has(r.company_id)) continue
    const a = acc.get(usageKeyForPath(r.path))
    if (!a) continue
    a.companies.add(r.company_id)
    a.users.add(r.user_id)
    if (!r.tab) a.visits += Math.max(0, r.visits)
    a.seconds += Math.max(0, r.seconds)
    totalSeconds += Math.max(0, r.seconds)
  }
  for (const r of input.ai) {
    if (!r.company_id || !real.has(r.company_id)) continue
    const a = acc.get(r.source === null ? 'si_msk' : moduleForAiSource(r.source))
    if (!a) continue
    a.tokens += Math.max(0, r.tokens)
    a.ai_pln += Math.max(0, r.pln)
  }
  const pool = Math.max(0, input.pool_pln)
  const label = (k: UsageKey) =>
    k === CORE_KEY ? 'Rdzeń (faktury, KSeF, dokumenty, bank, podatki)' : (MODULES.find(m => m.key === k)?.label ?? k)
  const rows = keys.map(k => {
    const a = acc.get(k)!
    const enabled = k === CORE_KEY ? real.size : [...real.values()].filter(c => !c.disabled_modules.includes(k)).length
    const share = totalSeconds ? a.seconds / totalSeconds : 0
    const shared = pool * share
    const cost = a.ai_pln + shared
    return {
      key: k,
      label: label(k),
      enabled_companies: enabled,
      active_companies: a.companies.size,
      active_users: a.users.size,
      visits: a.visits,
      hours: r2(a.seconds / 3600),
      time_share: Math.round(share * 10000) / 10000,
      ai_tokens: a.tokens,
      ai_pln: r2(a.ai_pln),
      shared_pln: r2(shared),
      cost_pln: r2(cost),
      cost_per_company: a.companies.size ? r2(cost / a.companies.size) : null,
    }
  })
  rows.sort((x, y) => (x.key === CORE_KEY ? -1 : y.key === CORE_KEY ? 1 : y.cost_pln - x.cost_pln || y.hours - x.hours))
  return { companies: real.size, total_hours: r2(totalSeconds / 3600), pool_pln: r2(pool), rows }
}

/**
 * Propozycja miesięcznej ceny modułu dla firmy: koszt na aktywną firmę × narzut, w górę do pełnych 5 zł,
 * nie mniej niż cena minimalna. Rdzeń i moduł bez użycia → null (nie ma z czego liczyć).
 */
export function suggestModulePrice(
  row: Pick<ModuleUsageRow, 'key' | 'cost_per_company'>,
  opts: { markup: number; minPrice: number },
): number | null {
  if (row.key === CORE_KEY || row.cost_per_company === null) return null
  const markup = Number.isFinite(opts.markup) && opts.markup > 0 ? opts.markup : 1
  const min = Number.isFinite(opts.minPrice) && opts.minPrice > 0 ? opts.minPrice : 0
  const raw = row.cost_per_company * markup
  return Math.max(min, Math.ceil(raw / 5) * 5)
}

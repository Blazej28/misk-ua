import { MODULES, type ModuleKey } from '@/lib/modules'
import {
  includedLabel,
  isFreeEverywhere,
  isIncluded,
  PACKAGE_ONLY,
  PLAN_CODES,
  PLAN_MODULE_KEYS,
  type ModulePlans,
  type PlanCode,
} from '@/lib/modules/plans'

/**
 * Dodatkowe moduły spoza pakietu firmy (decyzja właściciela 28.12.2026): 2 miesiące za darmo, potem 42 zł netto
 * miesięcznie za moduł, w zestawie taniej (3 za 100 zł, 5 za 150 zł). Czyste funkcje, testy: tests/dodatkowe-moduly.test.ts.
 *
 * Płaci się dopiero po kliknięciu „Zostaję z modułem”. Bez tego moduł po darmowym okresie sam się wyłącza (dane zostają).
 * Moduły włączone wcześniej nie mają wpisu w misk_company_addons i zostają bez dopłaty.
 */
export const ADDON_PRICE = 42
export const ADDON_TRIAL_MONTHS = 2
/** Zestawy: liczba modułów → cena netto za miesiąc. */
export const ADDON_BUNDLES = [
  { count: 5, price: 150 },
  { count: 3, price: 100 },
] as const
/** Ile dni przed końcem darmowego okresu przypominamy i ile dni po przypomnieniu najwcześniej wyłączamy. */
export const ADDON_REMIND_DAYS = 14
export const ADDON_MIN_NOTICE_DAYS = 7

/**
 * Domyślny podział: moduł → pakiety, w których jest w cenie (kody z misk_packages). Obowiązuje, dopóki superadmin nie ustawi
 * modułu inaczej w /nimda/moduly-w-pakietach. Moduł spoza tej listy jest za 0 zł w każdym pakiecie (oprócz PACKAGE_ONLY).
 * Wersja UA: cennika w hrywnach jeszcze nie ma (decyzja właściciela), więc lista jest pusta i każdy moduł jest bez dopłaty.
 */
export const ADDON_INCLUDED_IN: Partial<Record<ModuleKey, readonly PlanCode[]>> = {}

export const DEFAULT_MODULE_PLANS: ModulePlans = Object.fromEntries(
  PLAN_MODULE_KEYS.map(k => [k, { included: [...(ADDON_INCLUDED_IN[k] ?? PLAN_CODES)], solo: true }]),
)

/** Czy moduł jest w tym pakiecie dodatkowy (płatny po darmowym okresie). */
export function isAddonFor(key: string, packageCode: string, plans: ModulePlans): boolean {
  const plan = plans[key as ModuleKey]
  return !!plan && !isIncluded(plan, packageCode)
}

/**
 * Oznaczenie modułu na liście i w cenniku (decyzja właściciela 29.12.2026):
 * `paid` – dodatkowy moduł za dopłatą (poza pakietami, w których jest w cenie), `package` – tylko jako część pakietu,
 * nie sprzedajemy go osobno, `free` – 0 zł w każdym pakiecie.
 */
export type ModulePricing = 'paid' | 'package' | 'free'

export function modulePricing(key: ModuleKey, plans: ModulePlans): ModulePricing {
  if (PACKAGE_ONLY.includes(key)) return 'package'
  const plan = plans[key]
  return !plan || isFreeEverywhere(plan) ? 'free' : 'paid'
}

/** Moduły płatne w cenniku: `title` + ewentualnie `packages`, `solo` – czy można kupić sam moduł w pakiecie Start. */
export interface PaidModuleGroup {
  title: string
  packages: string | null
  solo: boolean
  modules: string[]
}

/** Nazwy modułów do cennika: płatne pogrupowane według pakietu, w którym są w cenie, osobno darmowe. */
export function modulePriceList(plans: ModulePlans): { paid: PaidModuleGroup[]; free: string[] } {
  const groups = new Map<string, PaidModuleGroup>()
  const free: string[] = []
  for (const m of [...MODULES].sort((a, b) => a.label.localeCompare(b.label, 'pl'))) {
    const pricing = modulePricing(m.key, plans)
    if (pricing === 'free') free.push(m.label)
    if (pricing !== 'paid') continue
    const plan = plans[m.key]!
    const { text: title, packages } = includedLabel(plan)!
    const solo = plan.solo || isIncluded(plan, 'start')
    const id = `${title}|${packages}|${solo}`
    const group = groups.get(id) ?? { title, packages, solo, modules: [] }
    group.modules.push(m.label)
    groups.set(id, group)
  }
  return { paid: [...groups.values()].sort((a, b) => b.modules.length - a.modules.length), free }
}

/** Cena netto za miesiąc za tyle modułów, z zestawami (najtańszy podział). */
export function addonsPrice(count: number): number {
  let left = Math.max(0, Math.floor(count))
  let sum = 0
  for (const b of ADDON_BUNDLES) {
    sum += Math.floor(left / b.count) * b.price
    left %= b.count
  }
  return sum + left * ADDON_PRICE
}

export interface AddonRow {
  module_key: string
  trial_until: string
  accepted_at: string | null
  paid_from: string | null
  ended_at: string | null
}

/** Ten sam dzień za `n` miesięcy (31 → ostatni dzień krótszego miesiąca). */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10)
}

export function addonDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Koniec darmowego okresu: 2 miesiące od włączenia, ale nie wcześniej niż koniec okresu próbnego całego programu. */
export function addonTrialUntil(today: string, companyFreeUntil: string | null | undefined): string {
  const end = addMonths(today, ADDON_TRIAL_MONTHS)
  return companyFreeUntil && companyFreeUntil > end ? companyFreeUntil : end
}

/** Pierwszy płatny miesiąc: pierwszy pełny miesiąc po darmowym okresie, a gdy on już minął – następny miesiąc. */
export function addonPaidFrom(trialUntil: string, today: string): string {
  const from = trialUntil > today ? trialUntil : today
  return from.endsWith('-01') && trialUntil > today ? from : `${addMonths(`${from.slice(0, 7)}-01`, 1)}`
}

export type AddonState = 'trial' | 'accepted' | 'paid' | 'ended'

export function addonState(row: AddonRow, today: string): AddonState {
  if (row.ended_at) return 'ended'
  if (!row.accepted_at || !row.paid_from) return 'trial'
  return row.paid_from <= today ? 'paid' : 'accepted'
}

/**
 * Moduły do faktury za miesiąc RRRR-MM: zaakceptowane, po darmowym okresie, niewyłączone przed tym miesiącem
 * i niewchodzące w pakiet, który firma ma w tym miesiącu.
 */
export function billableAddons(rows: AddonRow[], month: string, packageCode: string, plans: ModulePlans): string[] {
  const start = `${month}-01`
  return rows
    .filter(
      r =>
        !!r.accepted_at &&
        !!r.paid_from &&
        r.paid_from <= start &&
        (!r.ended_at || r.ended_at >= start) &&
        isAddonFor(r.module_key, packageCode, plans),
    )
    .map(r => r.module_key)
}

/**
 * Co płatny moduł oznacza dla tej firmy: `offer` – można włączyć z darmowym okresem, `consent` – darmowy okres już był,
 * `trial` – trwa darmowy okres, `active` – firma została z modułem za opłatą, `free` – bez dopłaty
 * (moduł w cenie pakietu, włączony przed wprowadzeniem opłat albo firma, która nie płaci za moduły),
 * `locked` – w tym pakiecie nie można go dokupić, potrzebny wyższy pakiet.
 */
export type AddonStatus = 'locked' | 'offer' | 'consent' | 'trial' | 'active' | 'free'

export function addonStatus(
  key: string,
  on: boolean,
  view: {
    offered: readonly string[]
    locked?: readonly string[]
    items: readonly { key: string; state: AddonState; trial_until: string }[]
  },
  today: string,
): AddonStatus {
  if (!view.offered.includes(key)) return 'free'
  const item = view.items.find(i => i.key === key)
  if (!on && view.locked?.includes(key)) return 'locked'
  if (!on) return item && item.trial_until <= today ? 'consent' : 'offer'
  if (!item || item.state === 'ended') return 'free'
  return item.state === 'trial' ? 'trial' : 'active'
}

const zl = (n: number) => `${n} грн`
export const ADDON_PRICING_TEXT = `Dodatkowy moduł spoza pakietu: ${ADDON_TRIAL_MONTHS} miesiące za darmo, potem ${zl(ADDON_PRICE)} netto miesięcznie, 3 moduły ${zl(addonsPrice(3))}, 5 modułów ${zl(addonsPrice(5))}. Płacisz tylko za te, które potwierdzisz przyciskiem „Zostaję z modułem”.`

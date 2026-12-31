import { round2 } from '@/lib/utils'

/** Czas pracy na zleceniach – część czysta: sumy godzin, kosztu i kwoty dla klienta, pozycje na fakturę. */

export const MODULE_KEY = 'job_time' as const

export interface TimeEntry {
  id: string
  worker: string
  work_date: string
  hours: number
  description: string | null
  project_id: string | null
  service_order_id: string | null
  /** Koszt godziny (np. stawka brutto pracownika z narzutami) */
  cost_rate: number | null
  /** Stawka netto dla klienta; null = godziny nie do rozliczenia z klientem */
  bill_rate: number | null
  invoice_id: string | null
  service_line_id: string | null
}

/** Koszt godziny to pośrednio płaca konkretnej osoby: widzi go tylko właściciel, administrator i księgowa. */
const COST_ROLES = ['company_owner', 'company_admin', 'accountant', 'accountant_admin']
export const canSeeCosts = (a: { isSuperAdmin: boolean; role: string | null }) =>
  a.isSuperAdmin || COST_ROLES.includes(a.role ?? '')

export const entryCost = (e: Pick<TimeEntry, 'hours' | 'cost_rate'>) => round2(e.hours * (e.cost_rate ?? 0))
export const entryValue = (e: Pick<TimeEntry, 'hours' | 'bill_rate'>) => round2(e.hours * (e.bill_rate ?? 0))
export const isSettled = (e: Pick<TimeEntry, 'invoice_id' | 'service_line_id'>) => !!(e.invoice_id || e.service_line_id)
/** Do rozliczenia z klientem: ma stawkę i nie jest jeszcze na fakturze ani na karcie zlecenia. */
export const isBillable = (e: TimeEntry) => e.bill_rate !== null && e.bill_rate > 0 && !isSettled(e)

export interface TimeTotals {
  hours: number
  cost: number
  value: number
  toBill: number
}
export function timeTotals(entries: TimeEntry[]): TimeTotals {
  const t = { hours: 0, cost: 0, value: 0, toBill: 0 }
  for (const e of entries) {
    t.hours += e.hours
    t.cost += entryCost(e)
    t.value += entryValue(e)
    if (isBillable(e)) t.toBill += entryValue(e)
  }
  return { hours: round2(t.hours), cost: round2(t.cost), value: round2(t.value), toBill: round2(t.toBill) }
}

/** „2:30”, „2,5”, „2.5”, „2h 30” → godziny; null = nie da się odczytać albo poza zakresem (0–24]. */
export function parseHours(v: unknown): number | null {
  const s = String(v ?? '')
    .trim()
    .toLowerCase()
  const hm = s.match(/^(\d{1,2})\s*(?::|h|godz\.?)\s*(\d{1,2})?\s*(?:m|min\.?)?$/)
  const n = hm
    ? Number(hm[2] ?? 0) < 60
      ? Number(hm[1]) + Number(hm[2] ?? 0) / 60
      : Number.NaN
    : /^\d{1,2}([.,]\d{1,2})?\s*(?:h|godz\.?|godzin[ay]?)?$/.test(s)
      ? Number.parseFloat(s.replace(',', '.'))
      : Number.NaN
  return n > 0 && n <= 24 ? round2(n) : null
}

/**
 * Pozycje na fakturę: jedna na zlecenie i stawkę („Robocizna: Strona www, 12,5 godz. × 150”).
 * Wpisy z różnych dni i osób się sumują, bo klient płaci za godziny, a nie za wpisy.
 */
export function billLines(entries: TimeEntry[], jobName: (e: TimeEntry) => string) {
  const groups = new Map<string, { name: string; quantity: number; unit_price: number }>()
  for (const e of entries.filter(isBillable)) {
    const job = jobName(e)
    const key = `${job}|${e.bill_rate}`
    const g = groups.get(key) ?? { name: `Robocizna${job ? `: ${job}` : ''}`, quantity: 0, unit_price: e.bill_rate! }
    g.quantity = round2(g.quantity + e.hours)
    groups.set(key, g)
  }
  return [...groups.values()]
}

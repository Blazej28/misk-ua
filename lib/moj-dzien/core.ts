/**
 * Mój dzień (Panel biura → „Mój dzień”, /moj-dzien): jedna lista zadań biura na dziś ze wszystkich klientów.
 * Zadania liczą się same z danych programu; do tego zadania dopisane ręcznie (office_tasks).
 */

import type { DocReview } from '@/lib/reviews/core'

import { dueWindowEnd } from '@/lib/tax/deadlines'

export type DayTaskKind = 'deadline' | 'unpaid' | 'ksef' | 'missing' | 'czuwanie' | 'changes' | 'review' | 'manual'

export interface DayTask {
  key: string
  kind: DayTaskKind
  company_id: string | null
  company_name: string | null
  title: string
  detail?: string
  href: string | null
  /** RRRR-MM-DD – termin (sortowanie, „dziś”, „po terminie”) */
  due?: string | null
  /** Kwota do zapłaty w PLN (podatki i ZUS) */
  amount?: number
  /** Zadanie ręczne */
  task_id?: string
  assignee_id?: string | null
  assignee_name?: string | null
}

export const KIND_LABEL: Record<DayTaskKind, string> = {
  deadline: 'Termin',
  unpaid: 'Niezapłacone',
  ksef: 'KSeF',
  missing: 'Braki',
  czuwanie: 'MiSKa proponuje',
  changes: 'Zmiany po zamknięciu',
  review: 'Druga para oczu',
  manual: 'Zadanie',
}

/** Kolejność: po terminie i dziś najpierw, potem wg terminu, potem rodzaj, potem firma. */
const KIND_ORDER: DayTaskKind[] = ['deadline', 'unpaid', 'review', 'manual', 'changes', 'missing', 'ksef', 'czuwanie']

export function sortTasks(tasks: DayTask[], today: string): DayTask[] {
  const bucket = (t: DayTask) => (t.due ? (t.due <= today ? 0 : 1) : 2)
  return [...tasks].sort(
    (a, b) =>
      bucket(a) - bucket(b) ||
      (a.due ?? '9999').localeCompare(b.due ?? '9999') ||
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
      (a.company_name ?? '').localeCompare(b.company_name ?? ''),
  )
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function dueLabel(due: string | null | undefined, today: string): string {
  if (!due) return ''
  if (due < today) return 'po terminie'
  if (due === today) return 'dziś'
  if (due === addDays(today, 1)) return 'jutro'
  return `${due.slice(8, 10)}.${due.slice(5, 7)}`
}

const TAX_NAME: Record<string, string> = {
  VAT: 'VAT',
  PIT: 'PIT',
  PIT4: 'PIT-4',
  CIT: 'CIT',
  ZUS: 'ZUS',
  ZUS_SPOLKA: 'ZUS wspólników',
  PPK: 'PPK',
  OTHER: 'inne',
}
export const taxName = (t: string) => TAX_NAME[t] ?? t

export interface ObligationRow {
  company_id: string
  tax_type: string
  amount: number
  paid_amount: number
  due_date: string
  status: string | null
  sent_at: string | null
  client_paid_at: string | null
  month: string
}

/**
 * Zobowiązania z terminem w ciągu 5 dni roboczych i wszystkie niezapłacone po terminie (ten sam zakres co kafelek):
 * niewysłane klientowi → „Wyślij kwoty”, wysłane i niezapłacone → „Klient jeszcze nie zapłacił”.
 * Jedno zadanie na firmę i rodzaj (wysyłka / zapłata), z listą podatków.
 */
export function obligationTasks(rows: ObligationRow[], names: Map<string, string>, today: string): DayTask[] {
  const limit = dueWindowEnd(today)
  const groups = new Map<
    string,
    { kind: 'deadline' | 'unpaid'; company: string; due: string; types: string[]; amount: number }
  >()
  for (const r of rows) {
    if (r.tax_type === 'FEE') continue
    if (r.status === 'paid' || r.client_paid_at) continue
    if (r.amount - (r.paid_amount || 0) <= 0.005) continue
    if (r.due_date > limit) continue
    const kind = r.sent_at ? 'unpaid' : 'deadline'
    const key = `${kind}|${r.company_id}`
    const g = groups.get(key) ?? { kind, company: r.company_id, due: r.due_date, types: [], amount: 0 }
    if (r.due_date < g.due) g.due = r.due_date
    g.amount += r.amount - (r.paid_amount || 0)
    const n = taxName(r.tax_type)
    if (!g.types.includes(n)) g.types.push(n)
    groups.set(key, g)
  }
  return [...groups.entries()].map(([key, g]) => ({
    key,
    kind: g.kind,
    company_id: g.company,
    company_name: names.get(g.company) ?? null,
    title:
      g.kind === 'deadline'
        ? `Wyślij klientowi kwoty do zapłaty: ${g.types.join(', ')}`
        : `Klient jeszcze nie zapłacił: ${g.types.join(', ')}`,
    href: '/tax-obligations/klienci',
    due: g.due,
    amount: Math.round(g.amount * 100) / 100,
  }))
}

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10
  const m100 = n % 100
  return `${n} ${n === 1 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many}`
}
export { plural as dayPlural }

export interface Substitution {
  id: string
  from_user_id: string
  to_user_id: string
  date_from: string
  date_to: string
  cancelled_at?: string | null
}

/** Osoby, które `me` dziś zastępuje (zastępstwo trwa od date_from do date_to włącznie). */
export function coveringFor(subs: Substitution[], me: string, today: string): string[] {
  return [
    ...new Set(
      subs
        .filter(s => !s.cancelled_at && s.to_user_id === me && s.date_from <= today && s.date_to >= today)
        .map(s => s.from_user_id),
    ),
  ]
}

/** Druga para oczu: pliki do sprawdzenia (gdy to ja sprawdzam) i odesłane „Do poprawy” (gdy to ja prosiłam). */
export function reviewTasks(
  reviews: DocReview[],
  people: string[],
  names: Map<string, string>,
  nameOf: (id: string) => string | null,
): DayTask[] {
  // Tylko najnowsza prośba dla pliku: po ponownej prośbie stare „Do poprawy” znika
  const latest = new Map<string, DocReview>()
  for (const r of [...reviews].sort((a, b) => a.created_at.localeCompare(b.created_at)))
    if (r.status !== 'cancelled') latest.set(`${r.company_id}|${r.source}|${r.source_id}`, r)
  const out: DayTask[] = []
  for (const r of latest.values()) {
    const base = {
      company_id: r.company_id,
      company_name: names.get(r.company_id) ?? null,
      href: '/invoices/vat',
    }
    if (r.status === 'requested' && people.includes(r.reviewer_id))
      out.push({
        ...base,
        key: `review|${r.id}`,
        kind: 'review',
        title: `Sprawdź przed wysyłką: ${r.label}`,
        detail:
          [nameOf(r.requested_by) && `Prosi: ${nameOf(r.requested_by)}`, r.request_note].filter(Boolean).join(' – ') ||
          undefined,
        assignee_id: r.reviewer_id,
      })
    else if (r.status === 'changes' && people.includes(r.requested_by))
      out.push({
        ...base,
        key: `review|${r.id}`,
        kind: 'review',
        title: `Do poprawy: ${r.label}`,
        detail:
          [nameOf(r.reviewer_id) && `Odesłane przez: ${nameOf(r.reviewer_id)}`, r.note].filter(Boolean).join(' – ') ||
          undefined,
        assignee_id: r.requested_by,
      })
  }
  return out
}

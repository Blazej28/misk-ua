import { effectiveDueDate } from '@/lib/tax/due-dates'
import { dueWindowEnd } from '@/lib/tax/deadlines'
import { round2 } from '@/lib/utils'
import type { Permission } from '@/lib/team'

/**
 * Listy „Do zrobienia u wszystkich klientów” (audyt UX-05). Kafelek na Panelu księgowej i lista pod nim liczą te same
 * wiersze: warunki są tylko tutaj i w lib/office/queue-server.ts.
 */
export const QUEUE_KINDS = ['ksef', 'zmiany', 'zamkniecie', 'podatki'] as const
export type QueueKind = (typeof QUEUE_KINDS)[number]
export const isQueueKind = (v: unknown): v is QueueKind => (QUEUE_KINDS as readonly unknown[]).includes(v)

/** Uprawnienie, które księgowa musi mieć w firmie, żeby firma była na liście i w liczniku. */
export const QUEUE_PERMISSION: Record<QueueKind, Permission> = {
  ksef: 'ksef',
  zmiany: 'finance',
  zamkniecie: 'finance',
  podatki: 'finance',
}

/** Podatki i składki: po terminie i płatne w ciągu tylu dni. */

export interface TaxDueRow {
  id: string
  company_id: string
  month: string
  tax_type: string
  amount: number | string | null
  paid_amount: number | string | null
  due_date: string | null
}
export interface TaxDueItem {
  id: string
  company_id: string
  month: string
  tax_type: string
  left: number
  due_date: string | null
  overdue: boolean
}

/** Niezapłacone pozycje po terminie i płatne w ciągu 5 dni roboczych, z terminem przesuniętym na dzień roboczy. */
export function taxesDue(rows: TaxDueRow[], today: string): TaxDueItem[] {
  const until = dueWindowEnd(today)
  return rows
    .map(r => {
      const due = effectiveDueDate(r.tax_type, r.due_date)
      return {
        id: r.id,
        company_id: r.company_id,
        month: r.month,
        tax_type: r.tax_type,
        left: round2(Number(r.amount ?? 0) - Number(r.paid_amount ?? 0)),
        due_date: due,
        overdue: !!due && due < today,
      }
    })
    .filter(r => r.left > 0 && !!r.due_date && r.due_date <= until)
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))
}

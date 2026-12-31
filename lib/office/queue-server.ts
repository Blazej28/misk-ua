import { createServiceRoleClient } from '@/lib/supabase/server'
import { chunks, fetchAll } from '@/lib/supabase/fetch-all'
import { dueWindowEnd } from '@/lib/tax/deadlines'
import { taxesDue, type TaxDueItem, type TaxDueRow } from './queue-core'

/**
 * Wiersze list „Do zrobienia u wszystkich klientów” i liczników Panelu księgowej. Błąd zapytania rzuca wyjątek:
 * zero oznacza sprawdzone zero, nigdy awarię źródła.
 */

const db = () => createServiceRoleClient()
type Page<R> = PromiseLike<{ data: R[] | null; error: { message: string; code?: string } | null }>

/** Wszystkie wiersze dla listy firm (porcjami, bo długi filtr .in() nie mieści się w adresie). */
export async function forCompanies<R>(ids: string[], build: (ids: string[], from: number, to: number) => unknown) {
  const parts = await Promise.all(chunks(ids).map(c => fetchAll<R>((from, to) => build(c, from, to) as Page<R>)))
  return parts.flat()
}

export interface KsefQueueRow {
  id: string
  company_id: string
  review_status: 'new' | 'to_clarify'
  invoice_number: string | null
  seller_name: string | null
  buyer_name: string | null
  subject_type: string | null
  issue_date: string | null
  gross_amount: number | string | null
  currency: string | null
}
/** Faktury z KSeF do przejrzenia (Nowa) albo do wyjaśnienia, najstarsze pierwsze. */
export const loadKsefQueue = (ids: string[], statuses: KsefQueueRow['review_status'][]) =>
  forCompanies<KsefQueueRow>(ids, (c, from, to) =>
    db()
      .from('ksef_imported_invoices')
      .select(
        'id, company_id, review_status, invoice_number, seller_name, buyer_name, subject_type, issue_date, gross_amount, currency',
      )
      .in('company_id', c)
      .in('review_status', statuses)
      .order('issue_date')
      .order('id')
      .range(from, to),
  )

export interface ChangeQueueRow {
  id: string
  company_id: string
  month: string
  kind: 'added' | 'changed' | 'removed'
  label: string
  vat_delta: number | string
  tax_delta: number | string
  created_at: string
}
/** Nieprzyjęte zmiany w dokumentach zamkniętych miesięcy. */
export const loadChangesQueue = (ids: string[]) =>
  forCompanies<ChangeQueueRow>(ids, (c, from, to) =>
    db()
      .from('month_closing_changes')
      .select('id, company_id, month, kind, label, vat_delta, tax_delta, created_at')
      .in('company_id', c)
      .is('acknowledged_at', null)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, to),
  )

/** Firmy, które mają miesiąc zamknięty. */
export async function loadClosedCompanies(ids: string[], month: string): Promise<Set<string>> {
  const rows = await forCompanies<{ company_id: string }>(ids, (c, from, to) =>
    db()
      .from('month_closings')
      .select('company_id')
      .in('company_id', c)
      .eq('month', month)
      .eq('status', 'closed')
      .order('company_id')
      .order('id')
      .range(from, to),
  )
  return new Set(rows.map(r => r.company_id))
}

/** Podatki i składki po terminie i płatne w ciągu 5 dni roboczych. */
export async function loadTaxQueue(ids: string[], today: string): Promise<TaxDueItem[]> {
  const rows = await forCompanies<TaxDueRow>(ids, (c, from, to) =>
    db()
      .from('tax_obligations')
      .select('id, company_id, month, tax_type, amount, paid_amount, due_date')
      .in('company_id', c)
      .neq('status', 'paid')
      .lte('due_date', dueWindowEnd(today))
      .order('id')
      .range(from, to),
  )
  return taxesDue(rows, today)
}

export interface PanelCompany {
  id: string
  name: string
  nip: string | null
  tax_form: string | null
  legal_form: string | null
  ryczalt_rate: number | null
}
/** Firmy Panelu księgowej i list pod kafelkami (scope = null: wszystkie bez firm demo). */
export async function panelCompanies(scope: string[] | null): Promise<PanelCompany[]> {
  const cols = 'id, name, nip, tax_form, legal_form, ryczalt_rate'
  if (!scope)
    return fetchAll<PanelCompany>(
      (from, to) =>
        db()
          .from('companies')
          .select(cols)
          .is('deleted_at', null)
          .eq('is_demo', false)
          .order('name')
          .order('id')
          .range(from, to) as Page<PanelCompany>,
    )
  // Zakres z samymi własnymi firmami może mieć firmy demo tylko na koncie demo biura rachunkowego
  const rows = await forCompanies<PanelCompany>(scope, (c, from, to) =>
    db().from('companies').select(cols).in('id', c).is('deleted_at', null).order('name').order('id').range(from, to),
  )
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

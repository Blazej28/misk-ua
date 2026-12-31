import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { todayInPoland } from '@/lib/insurance/status'
import { round2 } from '@/lib/utils'

/**
 * „Zacznij od nowa”: wszystkie niezapłacone faktury zakupowe wystawione przed wybranym dniem oznaczamy jako zapłacone.
 * Nic nie usuwamy. Zapisy jednego kliknięcia mają wspólny numer operacji (x-misk-op), więc „Cofnij” w komunikacie
 * i „Cofnij ruch” w menu konta przywracają stan każdej faktury sprzed zmiany (historia działań).
 */

export interface UnpaidRow {
  id: string
  issue_date: string | null
  due_date: string | null
  gross_amount: number | string | null
  gross_pln: number | string | null
  paid_amount: number | string | null
  payment_status: string
}

export interface ResetPlan {
  count: number
  /** Suma „zostało do zapłaty” w PLN */
  total: number
  /** Faktury z terminem płatności od wybranego dnia (jeszcze nie zaległe) – zostają, gdy keepUpcoming */
  upcomingCount: number
  upcomingTotal: number
  ids: string[]
  upcomingIds: string[]
}

export const isDay = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const t = Date.parse(`${v}T00:00:00Z`)
  return Number.isFinite(t) && new Date(t).toISOString().startsWith(v)
}

const leftPln = (r: UnpaidRow) => {
  const gross = Number(r.gross_amount) || 0
  const rate = gross ? (Number(r.gross_pln ?? gross) || 0) / gross : 1
  return (gross - (Number(r.paid_amount) || 0)) * rate
}

export function splitRows(rows: UnpaidRow[], before: string) {
  const past = rows.filter(r => !!r.issue_date && r.issue_date < before)
  return {
    overdue: past.filter(r => !r.due_date || r.due_date < before),
    upcoming: past.filter(r => !!r.due_date && r.due_date >= before),
  }
}

/** Te same faktury, które pokazuje Zakupy → „Niezapłacone” (bez ukrytych, odrzuconych i szkiców ze zdjęć). */
async function unpaidRows(db: SupabaseClient, companyId: string, before: string): Promise<UnpaidRow[]> {
  return fetchAll<UnpaidRow>((from, to) =>
    db
      .from('ksef_imported_invoices')
      .select('id, issue_date, due_date, gross_amount, gross_pln, paid_amount, payment_status')
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .neq('payment_status', 'paid')
      .not('review_status', 'in', '(hidden,rejected)')
      .or('photo_review_status.is.null,photo_review_status.neq.pending')
      .lt('issue_date', before)
      .order('id')
      .range(from, to),
  )
}

export async function resetPlan(db: SupabaseClient, companyId: string, before: string): Promise<ResetPlan> {
  const { overdue, upcoming } = splitRows(await unpaidRows(db, companyId, before), before)
  const sum = (l: UnpaidRow[]) => round2(l.reduce((s, r) => s + leftPln(r), 0))
  return {
    count: overdue.length,
    total: sum(overdue),
    upcomingCount: upcoming.length,
    upcomingTotal: sum(upcoming),
    ids: overdue.map(r => r.id),
    upcomingIds: upcoming.map(r => r.id),
  }
}

/** Oznacza faktury jako zapłacone (jak „Oznacz jako zapłacone” na liście). Zwraca, ile się udało. */
export async function resetUnpaid(
  db: SupabaseClient,
  companyId: string,
  before: string,
  keepUpcoming: boolean,
  /** Tylko te faktury (lista z pytania MiSKi) */
  only?: Set<string>,
): Promise<{ done: number; failed: number; total: number }> {
  const { overdue, upcoming } = splitRows(await unpaidRows(db, companyId, before), before)
  const rows = (keepUpcoming ? overdue : [...overdue, ...upcoming]).filter(r => !only || only.has(r.id))
  const today = todayInPoland()
  let done = 0
  let failed = 0
  let total = 0
  for (let i = 0; i < rows.length; i += 10) {
    await Promise.all(
      rows.slice(i, i + 10).map(async r => {
        // Warunek na stan z odczytu: faktura zapłacona w tej chwili z wyciągu nie jest nadpisywana
        const { data, error } = await db
          .from('ksef_imported_invoices')
          .update({
            payment_status: 'paid',
            paid_amount: r.gross_amount,
            paid_at: today,
            updated_at: new Date().toISOString(),
          })
          .eq('id', r.id)
          .eq('company_id', companyId)
          .eq('payment_status', r.payment_status)
          .select('id')
        if (error || !data?.length) failed++
        else {
          done++
          total += leftPln(r)
        }
      }),
    )
  }
  return { done, failed, total: round2(total) }
}

import { createServiceRoleClient } from '@/lib/supabase/server'
import { computeMonthState } from '@/lib/closing/state'
import { monthLabelPl } from '@/lib/ksef/booking-month'
import type { SummaryInput } from './core'
import { bankVisibility } from '@/lib/bank/accountant-visibility'
import { summarizeMoney, type AccountSumIn } from '@/lib/bank/money-summary'
import { summarizeReceivables, type ReceivableRow } from '@/lib/client/receivables'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { todayPl } from '@/lib/czuwanie/server'
import { withEffectiveDue } from '@/lib/tax/due-dates'

type Db = ReturnType<typeof createServiceRoleClient>
type Access = { role: string | null; isSuperAdmin?: boolean } | null | undefined

/**
 * Pieniądze na rachunkach PLN jak na kaflu „Pieniądze” Panelu klienta (saldo z banku albo suma operacji w MiSK),
 * tylko z rachunków, które ta osoba widzi (księgowa: udostępnione jej przez właściciela).
 */
async function loadCash(db: Db, companyId: string, access: Access): Promise<SummaryInput['cash']> {
  const [acc, bal, sums, vis] = await Promise.all([
    db
      .from('company_bank_accounts')
      .select('id, name, bank_name, currency, kind, status, opening_balance, opening_balance_date')
      .eq('company_id', companyId),
    db
      .from('bank_connection_accounts')
      .select('bank_account_id, balance_amount, balance_at')
      .eq('company_id', companyId)
      .not('bank_account_id', 'is', null)
      .not('balance_amount', 'is', null),
    db.rpc('misk_bank_account_sums', { p_company: companyId }),
    bankVisibility(companyId, access),
  ])
  if (acc.error) return null
  const m = summarizeMoney(
    (acc.data ?? []).filter(a => vis.sees(a.id)),
    (bal.data ?? []).filter(b => vis.sees(b.bank_account_id)),
    sums.error ? [] : ((sums.data ?? []) as AccountSumIn[]),
  )
  if (!m.accounts.some(a => a.amount != null && a.currency === 'UAH')) return null
  return { total: m.totalPln, at: m.oldest }
}

/** Niezapłacone faktury sprzedaży wystawione w MiSK (te same zasady co kafel „Klienci zalegają”). */
async function loadReceivables(db: Db, companyId: string): Promise<SummaryInput['receivables']> {
  const rows = await fetchAll<ReceivableRow>((f, t) =>
    db
      .from('sales_invoices')
      .select(
        'id, kind, status, number, buyer_name, due_date, currency, gross_total, gross_pln, corrections_total, paid_amount, payment_status',
      )
      .eq('company_id', companyId)
      .eq('status', 'issued')
      .neq('payment_status', 'paid')
      .order('id')
      .range(f, t),
  )
  const r = summarizeReceivables(rows, todayPl())
  return { total: r.total, count: r.count, overdueTotal: r.overdueTotal, overdueCount: r.overdueCount }
}

/** Dane podsumowania miesiąca jednej firmy. Wynik liczy się jak w Rozliczeniu miesiąca. */
export async function loadSummary(
  companyId: string,
  month: string,
  opts: { access?: Access; showCash?: boolean } = {},
): Promise<SummaryInput> {
  const db = createServiceRoleClient()
  const [company, obligations, missing, closing, state] = await Promise.all([
    db.from('companies').select('name').eq('id', companyId).maybeSingle(),
    db
      .from('tax_obligations')
      .select('tax_type, amount, paid_amount, due_date, account_number, status, client_paid_at')
      .eq('company_id', companyId)
      .eq('month', month)
      .neq('tax_type', 'FEE')
      .order('due_date'),
    db
      .from('missing_requests')
      .select('description, amount')
      .eq('company_id', companyId)
      .eq('month', month)
      .eq('status', 'open')
      .order('created_at'),
    db.from('month_closings').select('status, snapshot').eq('company_id', companyId).eq('month', month).maybeSingle(),
    computeMonthState(companyId, month).catch(() => null),
  ])
  const [cash, receivables] = await Promise.all([
    opts.showCash ? loadCash(db, companyId, opts.access).catch(() => null) : Promise.resolve(null),
    loadReceivables(db, companyId).catch(() => null),
  ])
  const closed = closing.data?.status === 'closed'
  // Zamknięty miesiąc: wynik z chwili zamknięcia (to, co księgowa zatwierdziła)
  const snap = closed ? (closing.data?.snapshot as SummaryInput['totals'] | null) : null
  const totals = snap && typeof snap.revenue === 'number' ? snap : (state?.totals ?? null)
  return {
    companyName: (company.data?.name as string) ?? '',
    month,
    monthLabel: monthLabelPl(month),
    totals,
    obligations: withEffectiveDue(obligations.data).map(o => ({
      tax_type: o.tax_type as string,
      amount: Number(o.amount),
      paid_amount: Number(o.paid_amount || 0),
      due_date: o.due_date as string,
      account_number: (o.account_number as string) ?? null,
      paid: o.status === 'paid' || !!o.client_paid_at,
    })),
    missing: (missing.data ?? []).map(m => ({
      description: m.description as string,
      amount: m.amount == null ? null : Number(m.amount),
    })),
    closed,
    cash,
    receivables,
  }
}

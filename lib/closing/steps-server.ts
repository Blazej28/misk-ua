import { createServiceRoleClient } from '@/lib/supabase/server'
import { isUncovered } from '@/lib/bank/coverage'
import { bankVisibility, filterTxQuery, type BankVisibility } from '@/lib/bank/accountant-visibility'
import { accountsWithStatement } from '@/lib/bank/statement-files'
import { shiftMonth } from '@/lib/months'
import { accountingScope } from '@/lib/tax-forms'
import { czuwanieAlerts, todayPl } from '@/lib/czuwanie/server'
import { closingSteps, type StepFacts } from './steps-core'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

type Access = { role: string | null; isSuperAdmin?: boolean } | null | undefined

const monthEnd = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

type Failed = { error: unknown }
const countOf = (r: Failed & { count: number | null }) => (r.error ? null : (r.count ?? 0))

/** Operacje z miesiąca widoczne dla tej osoby (bez przelewów własnych i VAT); null = nie udało się wczytać wszystkich. */
async function bankCounts(
  companyId: string,
  from: string,
  to: string,
  vis: BankVisibility,
): Promise<{ total: number; uncovered: number } | null> {
  const db = createServiceRoleClient()
  let total = 0
  let uncovered = 0
  // stronami po 1000; powyżej 20 stron wynik byłby niepełny
  for (let page = 0; page < 20; page++) {
    const { data, error } = await filterTxQuery(
      db
        .from('bank_transactions')
        .select('id, amount, matched_amount, status, title, counterparty_name, transfer_kind')
        .eq('company_id', companyId)
        .gte('booking_date', from)
        .lte('booking_date', to)
        .order('id')
        .range(page * 1000, page * 1000 + 999),
      vis,
    )
    if (error || !data) return null
    for (const r of data as {
      id: string
      amount: number
      matched_amount: number
      status: string
      title: string | null
      counterparty_name: string | null
      transfer_kind?: string | null
    }[]) {
      if (r.transfer_kind === 'own' || r.transfer_kind === 'vat') continue
      total++
      if (isUncovered({ ...r, amount: Number(r.amount), matched_amount: Number(r.matched_amount) })) uncovered++
    }
    if (data.length < 1000) return { total, uncovered }
  }
  return null
}

/** Wysyłka JPK_V7 za miesiąc do MF; null = nie udało się sprawdzić. */
async function jpkFacts(companyId: string, month: string) {
  const db = createServiceRoleClient()
  const files = await allRows(
    db
      .from('jpk_files')
      .select('id')
      .eq('company_id', companyId)
      .eq('year', Number(month.slice(0, 4)))
      .eq('month', Number(month.slice(5, 7))),
  )
  if (files.error) return { jpkGenerated: null, jpkSent: null, jpkUpo: null }
  const ids = (files.data ?? []).map(r => r.id as string)
  if (!ids.length) return { jpkGenerated: false, jpkSent: false, jpkUpo: false }
  const subs = await rowsIn(ids, part =>
    db
      .from('mf_submissions')
      .select('status')
      .eq('company_id', companyId)
      .eq('source', 'jpk_v7')
      .eq('env', 'prod')
      .in('source_id', part),
  )
  if (subs.error) return { jpkGenerated: true, jpkSent: null, jpkUpo: null }
  const has = (status: string) => (subs.data ?? []).some(s => s.status === status)
  return { jpkGenerated: true, jpkSent: has('done') || has('sent'), jpkUpo: has('done') }
}

/** Zbiera fakty do kroków zamknięcia miesiąca jednej firmy. Błąd zapytania = null (nie wiadomo), nigdy zero. */
export async function closingStepFacts(companyId: string, month: string, access: Access): Promise<StepFacts> {
  const db = createServiceRoleClient()
  const from = `${month}-01`
  const to = monthEnd(month)
  const photos = () =>
    db
      .from('ksef_imported_invoices')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('photo_review_status', 'pending')
  // Faktury i paragony z „Moich dokumentów” bez kwot albo z błędem odczytu: w wyniku miesiąca są jako zero
  const unread = () =>
    db
      .from('documents')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .in('document_type', ['sales_invoice', 'invoice', 'cost_invoice', 'receipt'])
      .is('duplicate_of', null)
      .is('ksef_invoice_id', null)
      .is('sales_invoice_id', null)
      .is('related_invoice_id', null)
      .is('superseded_at', null)
      .neq('status', 'rejected')
      .or('ai_net_amount.is.null,photo_draft_error.not.is.null')
  const vis = await bankVisibility(companyId, access)

  const [
    company,
    accounts,
    missing,
    unbooked,
    dated,
    undated,
    obligations,
    closing,
    alerts,
    bank,
    jpk,
    statements,
    unread1,
    unread2,
  ] = await Promise.all([
    db
      .from('companies')
      .select('vat_payer, legal_form, tax_form, accounting_records')
      .eq('id', companyId)
      .maybeSingle(),
    db.from('company_bank_accounts').select('id, kind, status').eq('company_id', companyId),
    db
      .from('missing_requests')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('month', month)
      .eq('status', 'open'),
    db
      .from('ksef_imported_invoices')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('booking_type', 'none')
      .not('review_status', 'in', '(rejected,hidden)')
      .gte('issue_date', from)
      .lte('issue_date', to),
    photos().gte('issue_date', from).lte('issue_date', to),
    // Zdjęcie bez odczytanej daty może być z tego miesiąca, gdy przyszło do końca kolejnego
    photos()
      .is('issue_date', null)
      .gte('imported_at', from)
      .lt('imported_at', `${shiftMonth(month, 2)}-01`),
    db.from('tax_obligations').select('id, sent_at, tax_type').eq('company_id', companyId).eq('month', month),
    db.from('month_closings').select('status').eq('company_id', companyId).eq('month', month).maybeSingle(),
    czuwanieAlerts(db, [companyId], month, todayPl()).catch(() => null),
    bankCounts(companyId, from, to, vis).catch(() => null),
    jpkFacts(companyId, month),
    accountsWithStatement(month, companyId).catch(() => null),
    unread().eq('month', month),
    unread().is('month', null).gte('doc_date', from).lte('doc_date', to),
  ])

  const scope = company.error ? null : accountingScope(company.data)
  const active = (accounts.data ?? []).filter(a => a.status !== 'rejected' && a.kind !== 'vat')
  const visible = active.filter(a => vis.sees(a.id))
  const datedPhotos = countOf(dated)
  const undatedPhotos = countOf(undated)
  const unreadMonth = countOf(unread1)
  const unreadDated = countOf(unread2)
  const obl = obligations.error ? null : (obligations.data ?? []).filter(o => o.tax_type !== 'FEE')
  return {
    openMissing: countOf(missing),
    czuwanie: alerts ? (alerts.get(companyId) ?? []).length : null,
    unbooked: countOf(unbooked),
    photosPending: datedPhotos === null || undatedPhotos === null ? null : datedPhotos + undatedPhotos,
    unreadDocs: unreadMonth === null || unreadDated === null ? null : unreadMonth + unreadDated,
    bankTotal: accounts.error ? null : (bank?.total ?? null),
    bankUncovered: accounts.error ? null : (bank?.uncovered ?? null),
    bankNeeded: scope?.known ? scope.pelna : null,
    bankHidden: active.length - visible.length,
    bankStatements: statements ? visible.length > 0 && visible.every(a => statements.has(a.id)) : null,
    vatPayer: company.error ? null : company.data?.vat_payer !== false,
    ...jpk,
    obligations: obl ? obl.length : null,
    obligationsSent: obl ? obl.filter(o => !!o.sent_at).length : null,
    closed: closing.error ? null : closing.data?.status === 'closed',
  }
}

export async function closingStepsFor(companyId: string, month: string, access: Access) {
  const facts = await closingStepFacts(companyId, month, access)
  return { facts, steps: closingSteps(facts, month) }
}

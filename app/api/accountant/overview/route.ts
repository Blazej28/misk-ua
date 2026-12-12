import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { companyFormSummary } from '@/lib/tax-forms'
import { currentMonth, monthRange, shiftMonth } from '@/lib/months'
import { countsByCompany, documentsTotal } from '@/lib/office/counters-core'
import { pendingRegistrations } from '@/lib/zus/registration-data'
import { safeErrorText } from '@/lib/security/safe-error'

const OPEN_DOC_STATUSES = ['received', 'to_verify', 'ai_processing', 'ai_recognized', 'needs_description', 'needs_approval', 'unreadable'] as const

export const dynamic = 'force-dynamic'

const prevMonth = () => {
  const d = new Date()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - 1)
  return d.toISOString().slice(0, 7)
}

/**
 * GET /api/accountant/overview — Panel księgowej: wszystkie firmy, do których księgowa ma dostęp,
 * z tym, co wymaga uwagi (faktury z KSeF do przejrzenia, zmiany po zamknięciu, miesiąc do zamknięcia,
 * zobowiązania do zapłaty, nowe dokumenty).
 */
export async function GET() {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const supabase = createServiceRoleClient()
  const scope = u.scope
  let cq = supabase.from('companies').select('id, name, nip, tax_form, legal_form, ryczalt_rate').is('deleted_at', null).order('name').limit(200)
  // Lista własnych firm (scope) może zawierać firmy demo tylko na koncie demo biura rachunkowego;
  // superadmin (wszystkie firmy) nie widzi firm demo.
  if (scope) cq = cq.in('id', scope.length ? scope : ['__none__'])
  else cq = cq.eq('is_demo', false)
  const { data: companies, error } = await cq
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
  const ids = (companies ?? []).map(c => c.id)
  const month = prevMonth()
  const today = new Date().toISOString().slice(0, 10)
  const inIds = ids.length ? ids : ['__none__']

  const [ksef, changes, closings, obligations, docs, hrDocs, zusBal] = await Promise.all([
    supabase.from('ksef_imported_invoices').select('company_id, review_status').in('company_id', inIds).in('review_status', ['new', 'to_clarify']).limit(5000),
    supabase.from('month_closing_changes').select('company_id, month, vat_delta, tax_delta').in('company_id', inIds).is('acknowledged_at', null).limit(5000),
    supabase.from('month_closings').select('company_id, month, status').in('company_id', inIds).eq('month', month),
    supabase.from('tax_obligations').select('company_id, tax_type, amount, paid_amount, due_date, status').in('company_id', inIds).neq('status', 'paid').lte('due_date', new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)).limit(5000),
    // Dokumenty od klientów czekające na księgową (Otrzymany / Do weryfikacji, także stare statusy sprzed BUG-004);
    // dokument powiązany z fakturą z KSeF liczy się w „Faktury z KSeF do przejrzenia”, dubel i plik zbiorczy wcale
    supabase
      .from('documents')
      .select('company_id')
      .in('company_id', inIds)
      .in('status', [...OPEN_DOC_STATUSES])
      .is('duplicate_of', null)
      .is('ksef_invoice_id', null)
      .or('bundle_status.is.null,bundle_status.neq.parent')
      .limit(5000),
    // ważne pisma z kartotek pracowników (zajęcia komornicze, wypowiedzenia, L4), jeszcze nie załatwione
    supabase.from('attendance_worker_documents').select('company_id').in('company_id', inIds).eq('important', true).is('handled_at', null).limit(5000),
    // ostatni odczyt salda z eZUS (ZUS klientów); przed migracją 140 tabeli nie ma – wtedy pusto
    supabase.from('zus_balances').select('company_id, arrears').in('company_id', inIds).order('as_of', { ascending: false }).order('created_at', { ascending: false }).limit(5000),
  ])

  const count = <T extends { company_id: string }>(rows: T[] | null, pred: (r: T) => boolean = () => true) => {
    const m = new Map<string, number>()
    for (const r of rows ?? []) if (pred(r)) m.set(r.company_id, (m.get(r.company_id) ?? 0) + 1)
    return m
  }
  const ksefNew = count(ksef.data, r => r.review_status === 'new')
  const ksefClarify = count(ksef.data, r => r.review_status === 'to_clarify')
  const openChanges = count(changes.data)
  const newDocs = count(docs.data)
  const hrOpen = count(hrDocs.data)
  const closedSet = new Set((closings.data ?? []).filter(c => c.status === 'closed').map(c => c.company_id))
  const dueBy = new Map<string, { amount: number; overdue: number }>()
  for (const o of obligations.data ?? []) {
    const left = Math.max(0, Number(o.amount ?? 0) - Number(o.paid_amount ?? 0))
    if (!left) continue
    const cur = dueBy.get(o.company_id) ?? { amount: 0, overdue: 0 }
    cur.amount += left
    if (o.due_date && o.due_date < today) cur.overdue += left
    dueBy.set(o.company_id, cur)
  }

  const zusArrears = new Map<string, number>()
  for (const b of zusBal.data ?? []) if (!zusArrears.has(b.company_id)) zusArrears.set(b.company_id, Number(b.arrears || 0))
  // zgłoszenia ZUA / ZWUA (początek / koniec umów) w tym i poprzednim miesiącu, jeszcze nie pobrane
  const nowMonth = today.slice(0, 7)
  const docsMonth = currentMonth()
  const { from: dFrom, to: dTo } = monthRange(docsMonth)
  const [zusRegs, monthCounters] = await Promise.all([
    pendingRegistrations(supabase, (companies ?? []).map(c => c.id), [shiftMonth(nowMonth, -1), nowMonth]).catch(() => new Map<string, number>()),
    // Licznik dokumentów w bieżącym miesiącu (jak w Czas pracy → Liczniki dokumentów): faktury sprzedaży i zakupu, inne dokumenty, raporty kasy
    ids.length
      ? supabase.rpc('office_document_counters', { company_ids: ids, d_from: dFrom, d_to: dTo }).then(r => (r.error ? [] : ((r.data ?? []) as { company_id: string; counter: string; n: number }[])))
      : Promise.resolve([] as { company_id: string; counter: string; n: number }[]),
  ])
  const monthDocs = countsByCompany(ids, monthCounters)

  const rows = (companies ?? []).map(c => ({
    id: c.id,
    name: c.name,
    nip: c.nip,
    tax_form: companyFormSummary(c),
    ksef_new: ksefNew.get(c.id) ?? 0,
    ksef_to_clarify: ksefClarify.get(c.id) ?? 0,
    open_changes: openChanges.get(c.id) ?? 0,
    new_documents: newDocs.get(c.id) ?? 0,
    month_documents: documentsTotal(monthDocs[c.id]),
    hr_open: hrOpen.get(c.id) ?? 0,
    month_closed: closedSet.has(c.id),
    due_amount: Math.round((dueBy.get(c.id)?.amount ?? 0) * 100) / 100,
    overdue_amount: Math.round((dueBy.get(c.id)?.overdue ?? 0) * 100) / 100,
    zus_arrears: zusArrears.get(c.id) ?? 0,
  }))
  const sum = (k: keyof (typeof rows)[number]) => rows.reduce((s, r) => s + Number(r[k] || 0), 0)
  return NextResponse.json(
    {
      month,
      docs_month: docsMonth,
      companies: rows,
      totals: {
        companies: rows.length,
        ksef_new: sum('ksef_new'),
        ksef_to_clarify: sum('ksef_to_clarify'),
        open_changes: sum('open_changes'),
        new_documents: sum('new_documents'),
        month_documents: sum('month_documents'),
        hr_open: sum('hr_open'),
        to_close: rows.filter(r => !r.month_closed).length,
        due_amount: Math.round(sum('due_amount') * 100) / 100,
        overdue_amount: Math.round(sum('overdue_amount') * 100) / 100,
        zus_arrears_companies: rows.filter(r => r.zus_arrears > 0.005).length,
        zus_arrears_amount: Math.round(sum('zus_arrears') * 100) / 100,
        zus_registrations_pending: [...zusRegs.values()].reduce((a, n) => a + n, 0),
      },
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

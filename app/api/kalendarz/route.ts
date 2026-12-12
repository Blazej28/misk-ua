import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { deadlinesFor, deadlinesIcs, type DeadlineProfile } from '@/lib/tax/deadlines'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const isDate = (v: string | null) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '')

/**
 * GET /api/kalendarz?from&to[&format=ics] — terminy podatkowe i ZUS wszystkich firm biura
 * (wg formy prawnej, formy opodatkowania, VAT, okresu JPK, zatrudnienia i okresu zaliczek).
 * Status „JPK wygenerowany” na podstawie plików JPK zapisanych w aplikacji.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const sp = request.nextUrl.searchParams
  const today = new Date().toISOString().slice(0, 10)
  const from = isDate(sp.get('from')) ? sp.get('from')! : today
  const to = isDate(sp.get('to')) ? sp.get('to')! : new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10)
  const supabase = createServiceRoleClient()
  const scope = u.scope
  let cq = supabase.from('companies').select('id, name, nip, legal_form, tax_form, vat_payer, accounting_records').is('deleted_at', null).order('name').limit(500)
  if (scope) cq = cq.in('id', scope.length ? scope : ['__none__'])
  const { data: companies, error } = await cq
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
  const ids = (companies ?? []).map(c => c.id)
  const inIds = ids.length ? ids : ['__none__']
  const year = Number(from.slice(0, 4))
  const [inv, emp, pit, cit, jpk] = await Promise.all([
    supabase.from('invoice_settings').select('company_id, jpk_period').in('company_id', inIds),
    supabase.from('employees').select('company_id').in('company_id', inIds).limit(10000),
    supabase.from('pit_settings').select('company_id, year, settlement_period').in('company_id', inIds).in('year', [year - 1, year]),
    supabase.from('cit_settings').select('company_id, year, method').in('company_id', inIds).in('year', [year - 1, year]),
    supabase.from('jpk_files').select('company_id, year, month').in('company_id', inIds).gte('year', year - 1),
  ])
  const jpkPeriod = new Map((inv.data ?? []).map(r => [r.company_id, r.jpk_period === 'K' ? 'K' : 'M'] as const))
  const hasEmp = new Set((emp.data ?? []).map(r => r.company_id))
  const pitQ = new Set((pit.error ? [] : pit.data ?? []).filter(r => r.settlement_period === 'quarterly').map(r => r.company_id))
  const citQ = new Set((cit.error ? [] : cit.data ?? []).filter(r => r.method === 'quarterly').map(r => r.company_id))
  const jpkDone = new Set((jpk.data ?? []).map(r => `${r.company_id}|${String(r.month).padStart(2, '0')}/${r.year}`))

  const items = (companies ?? []).flatMap(c => {
    const p: DeadlineProfile = {
      id: c.id,
      name: c.name,
      legal_form: c.legal_form ?? null,
      tax_form: c.tax_form ?? null,
      vat_payer: c.vat_payer !== false,
      jpk_period: (jpkPeriod.get(c.id) ?? 'M') as 'M' | 'K',
      accounting_records: c.accounting_records ?? null,
      hasEmployees: hasEmp.has(c.id),
      pitQuarterly: pitQ.has(c.id),
      citQuarterly: citQ.has(c.id),
    }
    return deadlinesFor(p, from, to).map(d => ({ ...d, done: d.kind === 'vat' && jpkDone.has(`${d.companyId}|${d.period}`) }))
  })
  items.sort((a, b) => a.date.localeCompare(b.date) || a.company.localeCompare(b.company, 'pl'))

  if (sp.get('format') === 'ics') {
    return new NextResponse(deadlinesIcs(items), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="terminy-${from}-${to}.ics"` } })
  }
  return NextResponse.json({ from, to, items, companies: (companies ?? []).map(c => ({ id: c.id, name: c.name })) })
}

import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { historyCsv, purchaseEvents, salesEvents } from '@/lib/audit/history'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * GET /api/audit/history?company_id&from=YYYY-MM-DD&to=YYYY-MM-DD
 * „Historia do kontroli” w CSV: zdarzenia faktur (zakupy z KSeF / zdjęć i sprzedaż z aplikacji)
 * wystawionych w okresie – kto i kiedy dodał, sprawdził, zaksięgował, wystawił, wysłał do KSeF, zapłacił.
 * &format=json — te same zdarzenia jako JSON (ekran Historia działań).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'accounting' })
  if (g.error) return g.error
  const from = sp.get('from') ?? ''
  const to = sp.get('to') ?? ''
  if (!DATE.test(from) || !DATE.test(to) || from > to)
    return NextResponse.json({ error: 'Podaj okres od–do' }, { status: 400 })

  const supabase = createServiceRoleClient()
  const [ksef, sales, company] = await Promise.all([
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select('*')
        .eq('company_id', companyId!)
        .gte('issue_date', from)
        .lte('issue_date', to),
    ),
    allRows(
      supabase
        .from('sales_invoices')
        .select('*')
        .eq('company_id', companyId!)
        .gte('issue_date', from)
        .lte('issue_date', to),
    ),
    supabase.from('companies').select('name, nip').eq('id', companyId!).maybeSingle(),
  ])
  if (ksef.error)
    return NextResponse.json(
      { error: safeErrorText(ksef.error?.message) },
      { status: safeErrorStatus(ksef.error?.message) },
    )
  if (sales.error)
    return NextResponse.json(
      { error: safeErrorText(sales.error?.message) },
      { status: safeErrorStatus(sales.error?.message) },
    )

  const rowsK = (ksef.data ?? []) as Record<string, unknown>[]
  const rowsS = (sales.data ?? []) as Record<string, unknown>[]
  const ids = new Set<string>()
  for (const r of rowsK)
    for (const k of ['submitted_by', 'reviewed_by', 'booked_by', 'described_by'])
      if (typeof r[k] === 'string') ids.add(r[k] as string)
  for (const r of rowsS)
    for (const k of ['created_by', 'issued_by'])
      if (typeof r[k] === 'string' && r[k] !== 'recurring') ids.add(r[k] as string)
  const uuid = [...ids].filter(x => /^[0-9a-f-]{36}$/i.test(x))
  const { data: people } = uuid.length
    ? await supabase.from('users').select('id, name, email').in('id', uuid)
    : { data: [] }
  const names = new Map(
    (people ?? []).map((u: { id: string; name: string | null; email: string | null }) => [
      u.id,
      u.name || u.email || 'Osoba',
    ]),
  )
  const name = (id: unknown) => (typeof id === 'string' ? (names.get(id) ?? '') : '')

  // Sprzedaż z KSeF, która jest też wystawiona w aplikacji, opisuje faktura z aplikacji
  const appKsef = new Set(rowsS.map(r => r.ksef_number).filter(Boolean))
  const events = [
    ...rowsK
      .filter(r => !(r.subject_type === 'Subject1' && appKsef.has(r.ksef_number)))
      .flatMap(r => purchaseEvents(r, name)),
    ...rowsS.flatMap(r => salesEvents(r, name)),
  ]
  // format=json — podgląd na ekranie Historia działań (najnowsze najpierw)
  if (sp.get('format') === 'json') {
    const sorted = [...events].sort((a, b) => b.date.localeCompare(a.date))
    return NextResponse.json({ events: sorted.slice(0, 2000), total: sorted.length })
  }
  const nip = String(company.data?.nip ?? '').replace(/\D/g, '')
  const file = `historia_do_kontroli_${nip || 'firma'}_${from}_${to}.csv`
  return new NextResponse(historyCsv(events), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${file}"` },
  })
}

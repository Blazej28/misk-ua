import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isAccountantFor } from '@/lib/tax/access'
import { isMissingTable } from '@/lib/db-missing'
import { isAccountNumber } from '@/lib/gl/booking-accounts'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const MISSING = 'Harmonogramy RMK pojawią się po migracji 330-rmk-harmonogramy.sql.'
const COLS = 'id, name, doc_number, cost_account, rmk_account, amount, start_month, months, transfer, created_at'

/** GET ?company_id — harmonogramy rozliczeń międzyokresowych kosztów (RMK). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('gl_prepayments')
      .select(COLS)
      .eq('company_id', companyId!)
      .order('start_month', { ascending: false }),
  )
  if (error)
    return isMissingTable(error)
      ? NextResponse.json({ ready: false, items: [], canEdit: false, message: MISSING })
      : NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  return NextResponse.json({
    ready: true,
    items: (data ?? []).map(d => ({ ...d, amount: Number(d.amount) })),
    canEdit: isAccountantFor(g.access),
  })
}

/**
 * POST { company_id, action: 'add', item: { name, doc_number?, cost_account, amount, start_month, months, transfer } }
 * POST { company_id, action: 'delete', id } — usuwa harmonogram (dowody już w dzienniku zostają).
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!isAccountantFor(g.access)) return apiError(403, 'books_by_accountant')
  const supabase = createServiceRoleClient()
  if (body.action === 'delete') {
    const { error } = await supabase
      .from('gl_prepayments')
      .delete()
      .eq('id', String(body.id ?? ''))
      .eq('company_id', companyId!)
    if (error)
      return NextResponse.json(
        { error: isMissingTable(error) ? MISSING : safeErrorText(error.message) },
        { status: safeErrorStatus(error.message) },
      )
    return NextResponse.json({ ok: true })
  }
  if (body.action !== 'add') return apiError(400, 'unknown_action')
  const i = body.item ?? {}
  const amount = Number(
    String(i.amount ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  )
  const months = Number(i.months)
  const row = {
    company_id: companyId,
    name: String(i.name ?? '')
      .trim()
      .slice(0, 200),
    doc_number:
      String(i.doc_number ?? '')
        .trim()
        .slice(0, 100) || null,
    cost_account: String(i.cost_account ?? '').trim(),
    rmk_account: String(i.rmk_account ?? '640').trim() || '640',
    amount: Math.round(amount * 100) / 100,
    start_month: String(i.start_month ?? ''),
    months,
    transfer: i.transfer !== false,
    created_by: g.access.user.id,
  }
  if (!row.name) return NextResponse.json({ error: 'Podaj nazwę (np. „Ubezpieczenie OC 2027”)' }, { status: 400 })
  if (!(row.amount > 0)) return NextResponse.json({ error: 'Podaj kwotę do rozliczenia' }, { status: 400 })
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(row.start_month))
    return NextResponse.json({ error: 'Podaj pierwszy miesiąc rozliczenia' }, { status: 400 })
  if (!Number.isInteger(months) || months < 1 || months > 240)
    return NextResponse.json({ error: 'Liczba miesięcy: od 1 do 240' }, { status: 400 })
  if (!isAccountNumber(row.cost_account) || !isAccountNumber(row.rmk_account))
    return NextResponse.json({ error: 'Podaj numer konta kosztu (np. 402)' }, { status: 400 })
  const { data: acc } = await supabase
    .from('gl_accounts')
    .select('number')
    .eq('company_id', companyId!)
    .in('number', [row.cost_account, row.rmk_account])
  const have = new Set((acc ?? []).map(a => a.number))
  const missing = [row.cost_account, row.rmk_account].filter(n => !have.has(n))
  if (missing.length)
    return NextResponse.json({ error: `Brak konta w planie kont: ${missing.join(', ')}` }, { status: 400 })
  const { error } = await supabase.from('gl_prepayments').insert(row)
  if (error) return NextResponse.json({ error: isMissingTable(error) ? MISSING : error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

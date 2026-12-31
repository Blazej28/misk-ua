import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { canApprove, levelFor, type Approver } from '@/lib/produkcja/core'
import {
  MISSING_TABLE,
  cleanPoInput,
  dbError,
  isMissingTable,
  loadPoSettings,
  nextNumber,
  ownProject,
} from '@/lib/produkcja/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/produkcja/zamowienia?company_id — zamówienia zakupu, progi zatwierdzania, projekty. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { module: 'purchase_orders', view: 'documents' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [{ data, error }, settings, { data: projects }] = await Promise.all([
    supabase
      .from('purchase_orders')
      .select(
        '*, projects(name), invoice:ksef_imported_invoices(id, invoice_number, net_amount, gross_amount, payment_status)',
      )
      .eq('company_id', companyId!)
      .order('created_at', { ascending: false })
      .limit(500),
    loadPoSettings(companyId!),
    supabase
      .from('projects')
      .select('id, name, status')
      .eq('company_id', companyId!)
      .order('created_at', { ascending: false })
      .limit(300),
  ])
  if (error) {
    if (isMissingTable(error.message))
      return NextResponse.json({ orders: [], ready: false, message: MISSING_TABLE, settings, projects: [] })
    return dbError(error.message)
  }
  const a = g.access
  const orders = (data ?? []).map(o => {
    const level = levelFor(settings.levels, Number(o.net_total))
    const own = o.requested_by === a.user.id && a.role !== 'company_owner' && !a.isSuperAdmin
    return {
      ...o,
      approver: level.who,
      can_approve: o.status === 'to_approve' && !own && canApprove(a.role, level.who as Approver, a.isSuperAdmin),
    }
  })
  return NextResponse.json({
    orders,
    settings,
    projects: projects ?? [],
    me: { role: a.role, can_settings: a.isSuperAdmin || a.role === 'company_owner' || a.role === 'company_admin' },
    ready: true,
  })
}

/** POST /api/produkcja/zamowienia — nowe zamówienie (submit: true – od razu do zatwierdzenia). */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { module: 'purchase_orders', permission: 'documents', write: true })
  if (g.error) return g.error
  const { fields, error: invalid } = cleanPoInput(b, false)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  if (fields.project_id) fields.project_id = await ownProject(companyId!, fields.project_id as string)
  const supabase = createServiceRoleClient()
  for (let i = 0; i < 3; i++) {
    const n = await nextNumber('purchase_orders', companyId!, 'ZZ')
    const { data, error } = await supabase
      .from('purchase_orders')
      .insert({
        ...fields,
        ...n,
        company_id: companyId,
        status: b.submit ? 'to_approve' : 'draft',
        requested_by: g.access.user.id,
        requested_by_name: g.access.user.name,
      })
      .select('id, number')
      .single()
    if (!error) return NextResponse.json(data)
    if (!/duplicate|unique/i.test(safeErrorText(error.message))) return dbError(error.message)
  }
  return NextResponse.json({ error: 'Nie udało się nadać numeru, spróbuj ponownie' }, { status: 409 })
}

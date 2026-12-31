import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { prepareCashReport, rowToCashReport } from '@/lib/cash-register/core'
import type { CompanyAccess } from '@/lib/auth/company-access'
import { cashInputFromBody, canWriteCash, cashScope } from '@/lib/cash-register/access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

/** Raport może zmienić osoba z prawem zapisu; Kasjer bez dostępu do faktur tylko raport, który sam dodał. */
async function canTouch(access: CompanyAccess, id: string): Promise<boolean> {
  const scope = cashScope(access)
  if (!scope || !canWriteCash(access.permissions)) return false
  if (!scope.ownOnly) return true
  const { data } = await createServiceRoleClient()
    .from('cash_register_reports')
    .select('created_by')
    .eq('id', id)
    .maybeSingle()
  return !!data && data.created_by === access.user.id
}

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** PATCH /api/invoicing/cash-reports/:id — poprawka odczytanych kwot. Zapis oznacza raport jako sprawdzony. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('cash_register_reports', id, {
    module: 'cash_register',
    ownOnly: true,
    write: true,
  })
  if (g.error) return g.error
  if (!(await canTouch(g.access, id)))
    return NextResponse.json({ error: 'Nie masz uprawnień do zmiany sprzedaży' }, { status: 403 })
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const p = prepareCashReport(cashInputFromBody(body))
  if ('error' in p) return NextResponse.json({ error: p.error }, { status: 400 })
  // Osoba sprawdziła kwoty: zostawiamy tylko uwagi wynikające z samych liczb
  const { data, error } = await createServiceRoleClient()
    .from('cash_register_reports')
    .update({ ...p.report, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single()
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ report: rowToCashReport(data as Record<string, unknown>) })
}

/** DELETE /api/invoicing/cash-reports/:id — usuwa wpis sprzedaży z kasy (skan zostaje w dokumentach). */
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('cash_register_reports', id, {
    module: 'cash_register',
    ownOnly: true,
    write: true,
  })
  if (g.error) return g.error
  if (!(await canTouch(g.access, id)))
    return NextResponse.json({ error: 'Nie masz uprawnień do usuwania sprzedaży' }, { status: 403 })
  const { error } = await createServiceRoleClient().from('cash_register_reports').delete().eq('id', id)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}

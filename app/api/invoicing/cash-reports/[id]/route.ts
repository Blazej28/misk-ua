import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { prepareCashReport, rowToCashReport } from '@/lib/cash-register/core'
import { cashInputFromBody, canWriteCash } from '../shared'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** PATCH /api/invoicing/cash-reports/:id — poprawka odczytanych kwot. Zapis oznacza raport jako sprawdzony. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('cash_register_reports', id)
  if (g.error) return g.error
  if (!canWriteCash(g.access.permissions)) return NextResponse.json({ error: 'Nie masz uprawnień do zmiany sprzedaży' }, { status: 403 })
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
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ report: rowToCashReport(data as Record<string, unknown>) })
}

/** DELETE /api/invoicing/cash-reports/:id — usuwa wpis sprzedaży z kasy (skan zostaje w dokumentach). */
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('cash_register_reports', id)
  if (g.error) return g.error
  if (!canWriteCash(g.access.permissions)) return NextResponse.json({ error: 'Nie masz uprawnień do usuwania sprzedaży' }, { status: 403 })
  const { error } = await createServiceRoleClient().from('cash_register_reports').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

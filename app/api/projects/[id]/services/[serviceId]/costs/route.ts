import { NextRequest, NextResponse } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { currencyOf, monthOf, parseNumber } from '@/lib/it-projects/core'
import { loadService, saveMonthCost } from '@/lib/it-projects/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string; serviceId: string }> }

/** PUT …/costs — koszt miesiąca wpisany ręcznie { month: RRRR-MM, amount, currency, usage_quantity, usage_unit, note }. */
export async function PUT(request: NextRequest, { params }: Params) {
  const { id, serviceId } = await params
  const s = await loadService(id, serviceId)
  if (!s) return apiError(404, 'not_found')
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const month = monthOf(body.month)
  const amount = parseNumber(body.amount)
  const usage = parseNumber(body.usage_quantity)
  if (!month) return NextResponse.json({ error: 'Wybierz miesiąc' }, { status: 400 })
  if (amount === null || Number.isNaN(amount)) return NextResponse.json({ error: 'Podaj kwotę' }, { status: 400 })
  if (Number.isNaN(usage)) return NextResponse.json({ error: 'Nieprawidłowe zużycie' }, { status: 400 })
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
  try {
    await saveMonthCost(
      s,
      {
        month,
        amount,
        currency: currencyOf(body.currency),
        usage_quantity: usage,
        usage_unit: usage === null ? null : (str(body.usage_unit, 40) ?? 'szt.'),
        note: str(body.note, 500),
      },
      'manual',
      g.user.id,
    )
    return NextResponse.json({ ok: true })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** DELETE …/costs?month=RRRR-MM — usuwa koszt miesiąca (przy pobieraniu automatycznym miesiąc wróci z portalu). */
export async function DELETE(request: NextRequest, { params }: Params) {
  const { id, serviceId } = await params
  const s = await loadService(id, serviceId)
  if (!s) return apiError(404, 'not_found')
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const month = monthOf(request.nextUrl.searchParams.get('month'))
  if (!month) return NextResponse.json({ error: 'Wybierz miesiąc' }, { status: 400 })
  const { error } = await createServiceRoleClient()
    .from('project_service_costs')
    .delete()
    .eq('service_id', s.id)
    .eq('month', `${month}-01`)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

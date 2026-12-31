import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { WAREHOUSE_083_HINT } from '@/lib/warehouse/store'
import { createStocktake, listStocktakes } from '@/lib/warehouse/stocktake'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const missing = (m: string) =>
  /warehouse_stocktake|stocktake_id/.test(m) && /does not exist|schema cache|Could not find/i.test(m)

/** GET /api/invoicing/warehouse/stocktakes?company_id=… — lista remanentów. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'warehouse')
  if (g.error) return g.error
  try {
    return NextResponse.json({ enabled: true, stocktakes: await listStocktakes(companyId!) })
  } catch (e) {
    const m = (e as Error).message
    return missing(m) ? NextResponse.json({ enabled: false, setup: WAREHOUSE_083_HINT, stocktakes: [] }) : dbError(m)
  }
}

/** POST { company_id, date?, title? } — nowy remanent (arkusz spisu z natury). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'warehouse', true)
  if (g.error) return g.error
  try {
    const id = await createStocktake(companyId!, g.user.id, {
      date: typeof body.date === 'string' ? body.date : null,
      title: typeof body.title === 'string' ? body.title : null,
    })
    return NextResponse.json({ id })
  } catch (e) {
    const m = (e as Error).message
    if (missing(m)) return NextResponse.json({ error: WAREHOUSE_083_HINT }, { status: 500 })
    if (/Podaj|Nie znaleziono/.test(m)) return NextResponse.json({ error: safeErrorText(m) }, { status: 400 })
    return dbError(m)
  }
}

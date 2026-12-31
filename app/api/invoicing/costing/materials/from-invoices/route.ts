import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadCostingSettings } from '@/lib/invoicing/costing-store'
import {
  PURCHASES_SQL_HINT,
  mergeMaterial,
  purchaseCoverage,
  purchaseSummaries,
  purchasesMissing,
  resolvePendingPrice,
  scanPurchaseInvoices,
} from '@/lib/invoicing/purchase-prices-store'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** GET /api/invoicing/costing/materials/from-invoices?company_id=… — pokrycie faktur i ostatni zakup każdego produktu. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  if (!(await loadCostingSettings(companyId!))) return NextResponse.json({ enabled: false })
  try {
    const [coverage, purchases] = await Promise.all([purchaseCoverage(companyId!), purchaseSummaries(companyId!)])
    return NextResponse.json({ enabled: true, coverage, purchases })
  } catch (e) {
    const m = (e as Error).message
    return purchasesMissing(m) ? NextResponse.json({ enabled: true, setup: PURCHASES_SQL_HINT }) : dbError(m)
  }
}

/**
 * POST /api/invoicing/costing/materials/from-invoices
 * - bez action: przegląda nowe faktury zakupowe; nowe ceny czekają na decyzję,
 * - action=accept|skip (+ material_ids albo all=true): „Aktualizuj” / „Pomiń” nową cenę z faktury,
 * - action=merge (+ from, to): łączy materiał z innym (produkty z faktur i składniki zestawów przechodzą na „to”).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'offers', true)
  if (g.error) return g.error
  if (!(await loadCostingSettings(companyId!))) return apiError(403, 'pricing_disabled')
  try {
    if (body.action === 'accept' || body.action === 'skip') {
      const ids =
        body.all === true
          ? 'all'
          : Array.isArray(body.material_ids)
            ? body.material_ids.filter((x): x is string => typeof x === 'string')
            : []
      const count = await resolvePendingPrice(companyId!, ids, body.action)
      return NextResponse.json({ count, coverage: await purchaseCoverage(companyId!) })
    }
    if (body.action === 'merge') {
      if (typeof body.from !== 'string' || typeof body.to !== 'string')
        return NextResponse.json({ error: 'Wybierz materiał docelowy' }, { status: 400 })
      try {
        await mergeMaterial(companyId!, body.from, body.to)
      } catch (e) {
        const m = (e as Error).message
        if (/różne jednostki|Wybierz inny|Nie znaleziono/.test(m))
          return NextResponse.json({ error: safeErrorText(m) }, { status: 400 })
        throw e
      }
      return NextResponse.json({ ok: true, coverage: await purchaseCoverage(companyId!) })
    }
    const result = await scanPurchaseInvoices(companyId!)
    return NextResponse.json({ ...result, coverage: await purchaseCoverage(companyId!) })
  } catch (e) {
    const m = (e as Error).message
    return purchasesMissing(m) ? NextResponse.json({ error: PURCHASES_SQL_HINT }, { status: 500 }) : dbError(m)
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadCostingSettings } from '@/lib/invoicing/costing-store'
import { PURCHASES_SQL_HINT, purchaseCoverage, purchaseSummaries, purchasesMissing, scanPurchaseInvoices } from '@/lib/invoicing/purchase-prices-store'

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

/** POST /api/invoicing/costing/materials/from-invoices — przegląda nowe faktury zakupowe i aktualizuje ceny materiałów. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'offers')
  if (g.error) return g.error
  if (!(await loadCostingSettings(companyId!))) return NextResponse.json({ error: 'Kalkulacja cen nie jest włączona w tej firmie' }, { status: 403 })
  try {
    const result = await scanPurchaseInvoices(companyId!)
    return NextResponse.json({ ...result, coverage: await purchaseCoverage(companyId!) })
  } catch (e) {
    const m = (e as Error).message
    return purchasesMissing(m) ? NextResponse.json({ error: PURCHASES_SQL_HINT }, { status: 500 }) : dbError(m)
  }
}

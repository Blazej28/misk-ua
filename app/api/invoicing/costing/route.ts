import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadCostItems } from '@/lib/reports/data'
import {
  DEFAULT_COSTING,
  catalogPrice,
  cleanOfferCosting,
  hasCatalogCosts,
  suggestOverhead,
} from '@/lib/invoicing/costing'
import { loadCostingSettings } from '@/lib/invoicing/costing-store'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

const missingTable = (m: string) =>
  /offer_costing_settings|cost_labor/.test(m) && /does not exist|schema cache|Could not find/i.test(m)

/**
 * GET /api/invoicing/costing?company_id=…[&suggest=1&months=6|12]
 * Czy firma ma kalkulację cen z kosztów i jakie ma domyślne procenty.
 * suggest=1: propozycja kosztów stałych % z modułu kosztów (tylko z uprawnieniem do zestawień).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  const settings = await loadCostingSettings(companyId!)
  if (!settings) return NextResponse.json({ enabled: false })
  if (sp.get('suggest') !== '1') return NextResponse.json({ enabled: true, settings })

  const r = await guardCompany(companyId, undefined, 'reports', 'reports')
  if (r.error)
    return NextResponse.json({
      enabled: true,
      settings,
      suggestion: null,
      suggestion_error: 'Propozycja z kosztów firmy wymaga dostępu do zestawień',
    })
  const months = sp.get('months') === '6' ? 6 : 12
  try {
    const { items } = await loadCostItems(companyId!, '2000-01-01')
    return NextResponse.json({
      enabled: true,
      settings,
      suggestion: suggestOverhead(items, todayInCountry().slice(0, 7), months),
    })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/**
 * PUT /api/invoicing/costing — zmiana domyślnych procentów kalkulacji.
 * reprice=true: ceny netto w cenniku (pozycje z rozpisanymi kosztami) liczone od nowa z nowymi procentami.
 */
export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'offers', true)
  if (g.error) return g.error
  if (!(await loadCostingSettings(companyId!))) return apiError(403, 'pricing_disabled')
  const s = cleanOfferCosting({ ...DEFAULT_COSTING, ...body })!
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('offer_costing_settings')
    .update({
      waste_pct: s.waste_pct,
      overhead_pct: s.overhead_pct,
      profit_pct: s.profit_pct,
      updated_by: g.user.id,
      updated_at: new Date().toISOString(),
    })
    .eq('company_id', companyId!)
  if (error)
    return missingTable(error.message)
      ? NextResponse.json({ error: 'Brak tabel w bazie – migracje bazy jeszcze się nie wykonały' }, { status: 500 })
      : dbError(error.message)

  let repriced = 0
  if (body.reprice === true) {
    const { data: products, error: pe } = await allRows(
      supabase
        .from('invoice_products')
        .select('id, net_price, cost_base_material, cost_aux_material, cost_labor')
        .eq('company_id', companyId!),
    )
    if (pe) return dbError(pe.message)
    for (const p of products ?? []) {
      if (!hasCatalogCosts(p)) continue
      const price = catalogPrice(p, s)
      if (Number(p.net_price) === price) continue
      const { error: ue } = await supabase
        .from('invoice_products')
        .update({ net_price: price, updated_at: new Date().toISOString() })
        .eq('id', p.id)
      if (ue) return dbError(ue.message)
      repriced++
    }
  }
  return NextResponse.json({ settings: s, repriced })
}

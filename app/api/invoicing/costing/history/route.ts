import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { itemPriceHistory } from '@/lib/invoicing/costing'
import { loadCostingSettings } from '@/lib/invoicing/costing-store'

export const dynamic = 'force-dynamic'

/**
 * GET /api/invoicing/costing/history?company_id=…&product_ids=a,b&exclude=<id oferty>
 * Ostatnio użyte i ostatnio zaakceptowane wartości pozycji cennika w ofertach oraz średnia z 3 ostatnich ofert.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  if (!(await loadCostingSettings(companyId!))) return NextResponse.json({ history: {} })
  const ids = (sp.get('product_ids') ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(s => /^[0-9a-f-]{36}$/i.test(s))
    .slice(0, 300)
  if (!ids.length) return NextResponse.json({ history: {} })
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('sales_offers')
    .select('id, number, status, issue_date, items')
    .eq('company_id', companyId!)
    .not('costing', 'is', null)
    .order('issue_date', { ascending: false })
    .order('number_seq', { ascending: false })
    .limit(300)
  if (error) return dbError(error.message)
  return NextResponse.json({ history: itemPriceHistory(data ?? [], ids, sp.get('exclude')) })
}

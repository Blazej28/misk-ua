import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { parseLeaseInvoice } from '@/lib/leases/core'

/**
 * GET /api/leases/suggestions?company_id — podpowiedzi do formularza: leasingodawcy z faktur zakupowych firmy
 * (nazwa, NIP, numery umów odczytane z faktur, ostatnia rata netto), oraz auta i środki trwałe do wyboru.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'fleet', module: 'leases' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [inv, cars, assets] = await Promise.all([
    supabase
      .from('ksef_imported_invoices')
      .select('seller_name, seller_nip, net_amount, issue_date, xml_content')
      .eq('company_id', companyId!)
      .eq('subject_type', 'Subject2')
      .or('seller_name.ilike.%leas%,seller_name.ilike.%prime car%,seller_name.ilike.%grenke%')
      .order('issue_date', { ascending: false })
      .limit(200),
    supabase
      .from('vehicles')
      .select('id, registration, make, model')
      .eq('company_id', companyId!)
      .is('archived_at', null)
      .order('registration'),
    supabase
      .from('fixed_assets')
      .select('id, name, inventory_number')
      .eq('company_id', companyId!)
      .is('liquidation_date', null)
      .order('name')
      .limit(300),
  ])
  type Lessor = {
    lessor_name: string
    lessor_nip: string | null
    contracts: string[]
    last_installment_net: number | null
    count: number
  }
  const map = new Map<string, Lessor>()
  for (const r of inv.data ?? []) {
    const key = r.seller_nip || r.seller_name || ''
    if (!key) continue
    const cur: Lessor = map.get(key) ?? {
      lessor_name: r.seller_name ?? '',
      lessor_nip: r.seller_nip,
      contracts: [],
      last_installment_net: null,
      count: 0,
    }
    cur.count++
    const p = parseLeaseInvoice(r.xml_content as string | null)
    const c = /umow\S*\s*(?:nr\.?|numer)?\s*:?\s*([A-Z0-9][A-Z0-9/\-.]{2,30}[A-Z0-9])/i.exec(p.text)?.[1]
    if (c && !cur.contracts.includes(c) && cur.contracts.length < 5) cur.contracts.push(c)
    if (p.kind === 'installment' && cur.last_installment_net === null && r.net_amount !== null)
      cur.last_installment_net = Number(r.net_amount)
    map.set(key, cur)
  }
  return NextResponse.json({ lessors: [...map.values()], vehicles: cars.data ?? [], assets: assets.data ?? [] })
}

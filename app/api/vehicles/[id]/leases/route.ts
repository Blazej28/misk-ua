import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { cleanLeaseInput } from '@/lib/vehicles/input'
import { linkLeaseInvoices } from '@/lib/vehicles/lease-server'
import { parseLeaseInvoice } from '@/lib/vehicles/lease'

/** POST /api/vehicles/[id]/leases — nowa umowa leasingu auta; od razu przypina pasujące faktury leasingowe z KSeF. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('vehicles', id, { permission: 'finance', module: 'vehicles' })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const { fields, error: invalid } = cleanLeaseInput(b, false)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const supabase = createServiceRoleClient()
  if (fields.document_id) {
    const { data: doc } = await supabase.from('documents').select('id').eq('id', String(fields.document_id)).eq('company_id', g.companyId!).maybeSingle()
    if (!doc) fields.document_id = null
  }
  const { data, error } = await supabase
    .from('vehicle_leases')
    .insert({ ...fields, vehicle_id: id, company_id: g.companyId, created_by: g.access.user.id })
    .select('*')
    .single()
  if (error) {
    if (error.code === '42P01' || /vehicle_leases/.test(error.message)) return NextResponse.json({ error: 'Leasingi jeszcze nie są włączone w bazie. Spróbuj za chwilę.' }, { status: 503 })
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  const linked = await linkLeaseInvoices(String(g.companyId)).catch(() => ({ checked: 0, linked: 0 }))
  return NextResponse.json({ lease: data, linked: linked.linked })
}

/**
 * GET /api/vehicles/[id]/leases — podpowiedzi do formularza: leasingodawcy z faktur zakupowych firmy
 * (nazwa, NIP, numery umów odczytane z faktur, ostatnia rata netto).
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('vehicles', id, { view: 'documents', module: 'vehicles' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('ksef_imported_invoices')
    .select('seller_name, seller_nip, net_amount, issue_date, xml_content')
    .eq('company_id', g.companyId!)
    .eq('subject_type', 'Subject2')
    .or('seller_name.ilike.%leas%,seller_name.ilike.%prime car%')
    .order('issue_date', { ascending: false })
    .limit(200)
  type Lessor = { lessor_name: string; lessor_nip: string | null; contracts: string[]; last_installment_net: number | null; last_date: string | null; count: number }
  const map = new Map<string, Lessor>()
  for (const r of data ?? []) {
    const key = r.seller_nip || r.seller_name || ''
    if (!key) continue
    const cur: Lessor = map.get(key) ?? { lessor_name: r.seller_name ?? '', lessor_nip: r.seller_nip, contracts: [], last_installment_net: null, last_date: r.issue_date, count: 0 }
    cur.count++
    const p = parseLeaseInvoice(r.xml_content as string | null)
    const c = /umow\S*\s*(?:nr\.?|numer)?\s*:?\s*([A-Z0-9][A-Z0-9/\-.]{2,30}[A-Z0-9])/i.exec(p.text)?.[1]
    if (c && !cur.contracts.includes(c) && cur.contracts.length < 5) cur.contracts.push(c)
    if (p.kind === 'installment' && cur.last_installment_net === null && r.net_amount !== null) cur.last_installment_net = Number(r.net_amount)
    map.set(key, cur)
  }
  return NextResponse.json({ lessors: [...map.values()] })
}

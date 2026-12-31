import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'

export const dynamic = 'force-dynamic'

export interface SubcontractorCandidate {
  name: string
  nip: string | null
  email: string | null
  /** own: inna firma tej samej osoby w MiSK; contractor: kartoteka kontrahentów; supplier: dostawca z faktur zakupu; offer: wcześniejsza prośba */
  source: 'own' | 'contractor' | 'supplier' | 'offer'
}

const digits = (s: unknown) => String(s ?? '').replace(/[^0-9A-Za-z]/g, '')

/**
 * GET /api/invoicing/writer-offers/candidates?company_id=…&q=… — podpowiedzi „Firma podwykonawcy” w „Zostań protokolantem firmy”:
 * Twoje inne firmy w MiSK, kartoteka kontrahentów, dostawcy z faktur zakupu i wcześniejsze prośby (po nazwie albo numerze).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, 'invoices')
  if (g.error) return g.error
  const text = (sp.get('q') ?? '').trim()
  const safe = text.replace(/[%,()*"\\:]/g, ' ').trim()
  const supabase = createServiceRoleClient()
  const like = (cols: string[]) => cols.map(c => `${c}.ilike.%${safe}%`).join(',')

  const own = supabase
    .from('company_users')
    .select('companies!inner(id, name, nip, deleted_at, is_demo)')
    .eq('user_id', g.user.id)
    .is('companies.deleted_at', null)
    .limit(200)
  let con = supabase
    .from('invoice_contractors')
    .select('name, nip, tax_id, email')
    .eq('company_id', companyId!)
    .order('name')
    .limit(safe ? 50 : 200)
  let sup = supabase
    .from('ksef_imported_invoices')
    .select('seller_name, seller_nip, issue_date')
    .eq('company_id', companyId!)
    .neq('subject_type', 'Subject1')
    .not('seller_name', 'is', null)
    .order('issue_date', { ascending: false })
    .limit(1000)
  let off = supabase
    .from('protocol_writer_offers')
    .select('target_name, target_nip, target_email')
    .eq('from_company_id', companyId!)
    .order('created_at', { ascending: false })
    .limit(100)
  if (safe) {
    con = con.or(like(['name', 'nip', 'tax_id']))
    sup = sup.or(like(['seller_name', 'seller_nip']))
    off = off.or(like(['target_name', 'target_nip']))
  }
  const [ro, rc, rs, rf] = await Promise.all([own, con, sup, off])

  const out = new Map<string, SubcontractorCandidate>()
  const add = (c: SubcontractorCandidate) => {
    const key = digits(c.nip) || c.name.trim().toLowerCase()
    if (!c.name.trim() || !key) return
    const prev = out.get(key)
    if (!prev) out.set(key, c)
    else if (!prev.email && c.email) prev.email = c.email
  }
  const q = safe.toLowerCase()
  const qd = digits(safe)
  for (const r of (ro.data ?? []) as unknown as {
    companies: { id: string; name: string; nip: string | null; is_demo?: boolean | null }
  }[]) {
    const c = r.companies
    if (!c || c.id === companyId || c.is_demo) continue
    if (q && !c.name.toLowerCase().includes(q) && !(qd && digits(c.nip).includes(qd))) continue
    add({ name: c.name, nip: c.nip, email: null, source: 'own' })
  }
  for (const r of (rc.data ?? []) as {
    name: string
    nip: string | null
    tax_id: string | null
    email: string | null
  }[])
    add({ name: r.name, nip: r.nip || r.tax_id, email: r.email, source: 'contractor' })
  for (const r of (rs.data ?? []) as { seller_name: string; seller_nip: string | null }[])
    add({ name: r.seller_name, nip: r.seller_nip, email: null, source: 'supplier' })
  for (const r of (rf.data ?? []) as {
    target_name: string | null
    target_nip: string | null
    target_email: string | null
  }[])
    if (r.target_name) add({ name: r.target_name, nip: r.target_nip, email: r.target_email, source: 'offer' })
  const order = { own: 0, offer: 1, contractor: 2, supplier: 3 } as const
  const list = [...out.values()]
    .sort((a, b) => order[a.source] - order[b.source] || a.name.localeCompare(b.name, 'pl'))
    .slice(0, 30)
  return NextResponse.json({ candidates: list }, { headers: { 'Cache-Control': 'no-store' } })
}

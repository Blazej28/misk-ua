import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'

export const dynamic = 'force-dynamic'

export interface ContractorRow {
  key: string
  name: string
  nip: string | null
  tax_id: string | null
  address: string | null
  city: string | null
  email: string | null
  sales: number
  sales_gross: number
  purchases: number
  purchases_gross: number
  last_date: string | null
}

/**
 * GET /api/invoicing/contractors?company_id=…
 * Kontrahenci firmy z prawdziwych dokumentów: odbiorcy (faktury sprzedaży z aplikacji i z KSeF),
 * dostawcy (faktury zakupu z KSeF / zdjęć) i kontrahenci zaimportowani z innego programu.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [ra, rk, rc] = await Promise.all([
    supabase
      .from('sales_invoices')
      .select('buyer_nip, buyer_tax_id, buyer_name, buyer_address, buyer_postal_code, buyer_city, buyer_email, gross_total, issue_date, ksef_number, status')
      .eq('company_id', companyId!)
      .not('buyer_name', 'is', null)
      .limit(10000),
    supabase.from('ksef_imported_invoices').select('subject_type, seller_name, seller_nip, buyer_name, buyer_nip, gross_amount, issue_date, ksef_number').eq('company_id', companyId!).limit(20000),
    supabase.from('invoice_contractors').select('name, nip, tax_id, address, postal_code, city, email').eq('company_id', companyId!).limit(2000),
  ])
  if (ra.error) return dbError(ra.error.message)
  const map = new Map<string, ContractorRow>()
  const digits = (v: unknown) => (v ? String(v).replace(/\D/g, '') || null : null)
  const get = (name: string, nip: string | null, taxId: string | null) => {
    const key = nip ? `nip:${nip}` : taxId ? `tax:${taxId}` : `name:${name.toLowerCase().replace(/\s+/g, ' ').trim()}`
    let r = map.get(key)
    if (!r) {
      r = { key, name, nip, tax_id: taxId, address: null, city: null, email: null, sales: 0, sales_gross: 0, purchases: 0, purchases_gross: 0, last_date: null }
      map.set(key, r)
    }
    return r
  }
  const seen = (r: ContractorRow, d: unknown) => {
    if (typeof d === 'string' && (!r.last_date || d > r.last_date)) r.last_date = d
  }
  const appKsef = new Set<string>()
  for (const s of ra.data ?? []) {
    if (s.status === 'cancelled') continue
    if (s.ksef_number) appKsef.add(s.ksef_number)
    const r = get(s.buyer_name, digits(s.buyer_nip), s.buyer_nip ? null : s.buyer_tax_id)
    r.sales++
    r.sales_gross += Number(s.gross_total) || 0
    r.address ??= [s.buyer_address, s.buyer_postal_code].filter(Boolean).join(', ') || null
    r.city ??= s.buyer_city
    r.email ??= s.buyer_email
    seen(r, s.issue_date)
  }
  for (const k of rk.error ? [] : (rk.data ?? [])) {
    if (k.subject_type === 'Subject1') {
      // sprzedaż z KSeF wystawiona w aplikacji jest już policzona wyżej
      if (!k.buyer_name || (k.ksef_number && appKsef.has(k.ksef_number))) continue
      const r = get(k.buyer_name, digits(k.buyer_nip), null)
      r.sales++
      r.sales_gross += Number(k.gross_amount) || 0
      seen(r, k.issue_date)
    } else {
      if (!k.seller_name) continue
      const r = get(k.seller_name, digits(k.seller_nip), null)
      r.purchases++
      r.purchases_gross += Number(k.gross_amount) || 0
      seen(r, k.issue_date)
    }
  }
  // Tabela kontrahentów może jeszcze nie istnieć (przed migracją 025) — wtedy ją pomijamy
  for (const c of rc.error ? [] : (rc.data ?? [])) {
    const r = get(c.name, digits(c.nip), c.nip ? null : c.tax_id)
    r.address ??= [c.address, c.postal_code].filter(Boolean).join(', ') || null
    r.city ??= c.city
    r.email ??= c.email
  }
  const contractors = [...map.values()].map(r => ({ ...r, sales_gross: Math.round(r.sales_gross * 100) / 100, purchases_gross: Math.round(r.purchases_gross * 100) / 100 }))
  contractors.sort((x, y) => String(y.last_date ?? '').localeCompare(String(x.last_date ?? '')) || x.name.localeCompare(y.name, 'pl'))
  return NextResponse.json({ contractors })
}

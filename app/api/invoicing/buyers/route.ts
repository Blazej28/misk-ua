import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'

export const dynamic = 'force-dynamic'

export interface BuyerSuggestion {
  key: string
  id_type: 'NIP' | 'UE' | 'OTHER' | 'NONE'
  nip: string | null
  eu_code: string | null
  tax_id: string | null
  name: string
  address: string | null
  postal_code: string | null
  city: string | null
  country: string
  email: string | null
  invoices: number
  last_date: string | null
  source: 'app' | 'ksef'
}

/**
 * GET /api/invoicing/buyers?company_id=…&q=…
 * Kontrahenci z historii faktur sprzedaży (wystawionych w aplikacji i pobranych z KSeF),
 * od najczęściej / ostatnio używanych. Dane z aplikacji mają pierwszeństwo (mają adres).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const text = (sp.get('q') ?? '').trim()
  const safe = text.replace(/[%,()]/g, ' ')

  let a = supabase
    .from('sales_invoices')
    .select(
      'buyer_id_type, buyer_nip, buyer_eu_code, buyer_tax_id, buyer_name, buyer_address, buyer_postal_code, buyer_city, buyer_country, buyer_email, issue_date, created_at',
    )
    .eq('company_id', companyId!)
    .not('buyer_name', 'is', null)
    .order('issue_date', { ascending: false })
    .limit(1000)
  let k = supabase
    .from('ksef_imported_invoices')
    .select('buyer_name, buyer_nip, buyer_identifier_type, buyer_identifier_value, issue_date')
    .eq('company_id', companyId!)
    .eq('subject_type', 'Subject1')
    .not('buyer_name', 'is', null)
    .order('issue_date', { ascending: false })
    .limit(1000)
  if (safe) {
    a = a.or(`buyer_name.ilike.%${safe}%,buyer_nip.ilike.%${safe}%,buyer_tax_id.ilike.%${safe}%`)
    k = k.or(`buyer_name.ilike.%${safe}%,buyer_nip.ilike.%${safe}%,buyer_identifier_value.ilike.%${safe}%`)
  }
  const [ra, rk] = await Promise.all([a, k])
  if (ra.error) return dbError(ra.error.message)

  const map = new Map<string, BuyerSuggestion>()
  const keyOf = (nip: string | null, taxId: string | null, name: string) =>
    nip ? `nip:${nip}` : taxId ? `tax:${taxId}` : `name:${name.toLowerCase().replace(/\s+/g, ' ').trim()}`

  for (const r of ra.data ?? []) {
    const nip = r.buyer_nip ? String(r.buyer_nip).replace(/\D/g, '') : null
    const key = keyOf(nip, r.buyer_tax_id, r.buyer_name)
    const ex = map.get(key)
    if (ex) {
      ex.invoices++
      continue
    }
    map.set(key, {
      key,
      id_type: (r.buyer_id_type as BuyerSuggestion['id_type']) || (nip ? 'NIP' : 'NONE'),
      nip,
      eu_code: r.buyer_eu_code,
      tax_id: r.buyer_tax_id,
      name: r.buyer_name,
      address: r.buyer_address,
      postal_code: r.buyer_postal_code,
      city: r.buyer_city,
      country: r.buyer_country || 'PL',
      email: r.buyer_email,
      invoices: 1,
      last_date: r.issue_date,
      source: 'app',
    })
  }
  for (const r of rk.data ?? []) {
    const nip = r.buyer_nip ? String(r.buyer_nip).replace(/\D/g, '') : null
    const taxId = !nip && r.buyer_identifier_value ? String(r.buyer_identifier_value) : null
    const key = keyOf(nip, taxId, r.buyer_name)
    const ex = map.get(key)
    if (ex) {
      ex.invoices++
      if (r.issue_date && (!ex.last_date || r.issue_date > ex.last_date)) ex.last_date = r.issue_date
      continue
    }
    map.set(key, {
      key,
      id_type: nip ? 'NIP' : taxId ? 'OTHER' : 'NONE',
      nip,
      eu_code: null,
      tax_id: taxId,
      name: r.buyer_name,
      address: null,
      postal_code: null,
      city: null,
      country: 'PL',
      email: null,
      invoices: 1,
      last_date: r.issue_date,
      source: 'ksef',
    })
  }
  const buyers = [...map.values()]
    .sort((x, y) => String(y.last_date ?? '').localeCompare(String(x.last_date ?? '')) || y.invoices - x.invoices)
    .slice(0, 12)
  return NextResponse.json({ buyers })
}

import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { companyIdsWithView, requireUser } from '@/lib/auth/company-access'
import { cleanQuery, nipQuery, type InvoiceHit } from '@/lib/search/core'

export const dynamic = 'force-dynamic'

/**
 * GET /api/search?q=… — faktury we wszystkich firmach, w których osoba widzi dokumenty
 * (numer faktury, numer KSeF, NIP albo nazwa kontrahenta). Firmy i ekrany szuka sama przeglądarka.
 */
export async function GET(request: NextRequest) {
  const g = await requireUser()
  if (g.error) return g.error
  const q = cleanQuery(request.nextUrl.searchParams.get('q') ?? '')
  if (q.length < 3) return NextResponse.json({ invoices: [] })
  const ids = await companyIdsWithView(g.user, 'documents', { membersOnly: true })
  if (!ids?.length) return NextResponse.json({ invoices: [] })
  const db = createServiceRoleClient()
  const nip = nipQuery(q)
  const like = `%${q}%`
  const ksefOr = nip
    ? `seller_nip.ilike.%${nip}%,buyer_nip.ilike.%${nip}%,invoice_number.ilike.${like},ksef_number.ilike.${like}`
    : `invoice_number.ilike.${like},ksef_number.ilike.${like},seller_name.ilike.${like},buyer_name.ilike.${like}`
  const salesOr = nip
    ? `buyer_nip.ilike.%${nip}%,number.ilike.${like}`
    : `number.ilike.${like},buyer_name.ilike.${like}`
  const scope = ids.slice(0, 500)
  const [ksef, sales] = await Promise.all([
    db
      .from('ksef_imported_invoices')
      .select(
        'id, company_id, invoice_number, seller_nip, seller_name, buyer_nip, buyer_name, issue_date, gross_amount, currency, subject_type',
      )
      .in('company_id', scope)
      .not('review_status', 'eq', 'hidden')
      .or(ksefOr)
      .order('issue_date', { ascending: false })
      .limit(10),
    db
      .from('sales_invoices')
      .select('id, company_id, number, buyer_nip, buyer_name, issue_date, gross_total, currency, ksef_number')
      .in('company_id', scope)
      .neq('status', 'draft')
      .or(salesOr)
      .order('issue_date', { ascending: false })
      .limit(10),
  ])
  const hits: InvoiceHit[] = []
  const salesKsef = new Set<string>()
  for (const s of sales.data ?? []) {
    if (s.ksef_number) salesKsef.add(`${s.company_id}|${s.number}`)
    hits.push({
      id: s.id as string,
      source: 'sales',
      company_id: s.company_id as string,
      number: (s.number as string) ?? null,
      counterparty: (s.buyer_name as string) ?? null,
      nip: (s.buyer_nip as string) ?? null,
      issue_date: (s.issue_date as string) ?? null,
      gross: s.gross_total == null ? null : Number(s.gross_total),
      currency: (s.currency as string) ?? null,
      direction: 'sale',
    })
  }
  for (const k of ksef.data ?? []) {
    const sale = k.subject_type === 'Subject1'
    // Faktura wystawiona w aplikacji wraca z KSeF – pokazujemy ją raz (z Faktur → Sprzedaż)
    if (sale && salesKsef.has(`${k.company_id}|${k.invoice_number}`)) continue
    hits.push({
      id: k.id as string,
      source: 'ksef',
      company_id: k.company_id as string,
      number: (k.invoice_number as string) ?? null,
      counterparty: ((sale ? k.buyer_name : k.seller_name) as string) ?? null,
      nip: ((sale ? k.buyer_nip : k.seller_nip) as string) ?? null,
      issue_date: (k.issue_date as string) ?? null,
      gross: k.gross_amount == null ? null : Number(k.gross_amount),
      currency: (k.currency as string) ?? null,
      direction: sale ? 'sale' : 'purchase',
    })
  }
  hits.sort((a, b) => (b.issue_date ?? '').localeCompare(a.issue_date ?? ''))
  return NextResponse.json({ invoices: hits.slice(0, 15) }, { headers: { 'Cache-Control': 'no-store' } })
}

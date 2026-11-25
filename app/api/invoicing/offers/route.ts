import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { offerFieldsFromBody, offerNumber } from '@/lib/invoicing/offers'
import { checkOfferProject, offerDbError } from './shared'

export const dynamic = 'force-dynamic'

const LIST_COLUMNS =
  'id, number, title, status, issue_date, valid_until, buyer_name, buyer_nip, buyer_city, currency, net_total, gross_total, invoice_id, project_id, updated_at'

/** GET /api/invoicing/offers?company_id=… — lista ofert firmy (najnowsze na górze). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('sales_offers')
    .select(LIST_COLUMNS)
    .eq('company_id', companyId!)
    .order('issue_date', { ascending: false })
    .order('number_seq', { ascending: false })
    .limit(1000)
  if (error) return offerDbError(error.message)
  return NextResponse.json({ offers: data ?? [] })
}

/** POST /api/invoicing/offers — nowa oferta z kolejnym numerem OF/n/rok. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'offers')
  if (g.error) return g.error
  const fields = offerFieldsFromBody({ issue_date: new Date().toISOString().slice(0, 10), ...body })
  if ('error' in fields) return NextResponse.json({ error: fields.error }, { status: 400 })
  const projectErr = await checkOfferProject(companyId!, fields.project_id)
  if (projectErr) return NextResponse.json({ error: projectErr }, { status: 400 })

  const supabase = createServiceRoleClient()
  const year = Number(String(fields.issue_date).slice(0, 4))
  // Kolejny numer w roku; przy równoczesnym zapisie unikalny indeks odrzuci dubel, wtedy próbujemy dalej
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: last } = await supabase
      .from('sales_offers')
      .select('number_seq')
      .eq('company_id', companyId!)
      .eq('number_year', year)
      .order('number_seq', { ascending: false })
      .limit(1)
      .maybeSingle()
    const seq = ((last?.number_seq as number | undefined) ?? 0) + 1
    const { data, error } = await supabase
      .from('sales_offers')
      .insert({ ...fields, company_id: companyId, number_seq: seq, number_year: year, number: offerNumber(seq, year), created_by: g.user.id })
      .select('id, number')
      .single()
    if (!error) return NextResponse.json({ id: data.id, number: data.number })
    if (!/duplicate key|uq_sales_offers_number/i.test(error.message)) return offerDbError(error.message)
  }
  return NextResponse.json({ error: 'Nie udało się nadać numeru oferty, spróbuj ponownie' }, { status: 409 })
}

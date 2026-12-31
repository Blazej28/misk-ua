import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { offerFieldsFromBody } from '@/lib/invoicing/offers'
import { hasDocKind, insertOffer } from '@/lib/invoicing/offer-store'
import { docKindOf, docModule } from '@/lib/invoicing/offers'
import { checkOfferProject, offerDbError } from './shared'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

const LIST_COLUMNS =
  'id, number, title, status, issue_date, valid_until, buyer_name, buyer_nip, buyer_city, currency, net_total, gross_total, invoice_id, project_id, vehicle, updated_at'
const KIND_COLUMNS = ', doc_kind, source_id'

/** GET /api/invoicing/offers?company_id=…&kind=offer|order|delivery — lista dokumentów firmy (najnowsze na górze). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const kind = docKindOf(request.nextUrl.searchParams.get('kind'))
  // WZ to osobny moduł („wz”), oferty – „offers”
  const g = await guardCompany(companyId, undefined, 'invoices', docModule(kind))
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const withKind = await hasDocKind()
  if (!withKind && kind !== 'offer') return NextResponse.json({ offers: [], needsMigration: true })
  let q = supabase
    .from('sales_offers')
    .select(LIST_COLUMNS + (withKind ? KIND_COLUMNS : ''))
    .eq('company_id', companyId!)
  if (withKind) q = q.eq('doc_kind', kind)
  const { data, error } = await allRows(
    q.order('issue_date', { ascending: false }).order('number_seq', { ascending: false }),
  )
  if (error) return offerDbError(error.message)
  return NextResponse.json({ offers: data ?? [] })
}

/** POST /api/invoicing/offers — nowy dokument (kind: offer OF/n/rok, order OBJ/n/rok, delivery DL/n/rok). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const kind = docKindOf(body.kind)
  const g = await guardCompany(companyId, 'invoices', undefined, docModule(kind), true)
  if (g.error) return g.error
  const fields = offerFieldsFromBody({ issue_date: todayInCountry(), ...body })
  if ('error' in fields) return NextResponse.json({ error: fields.error }, { status: 400 })
  const projectErr = await checkOfferProject(companyId!, fields.project_id)
  if (projectErr) return NextResponse.json({ error: projectErr }, { status: 400 })

  if (kind !== 'offer') {
    if (!(await hasDocKind()))
      return NextResponse.json(
        { error: 'Видаткові накладні потребують оновлення бази даних (scripts/163-wz-dokumenty-wydania.sql).' },
        { status: 503 },
      )
    fields.doc_kind = kind
    if (typeof body.source_id === 'string' && /^[0-9a-f-]{36}$/.test(body.source_id)) {
      const { data: src } = await createServiceRoleClient()
        .from('sales_offers')
        .select('company_id')
        .eq('id', body.source_id)
        .maybeSingle()
      if (src?.company_id === companyId) fields.source_id = body.source_id
    }
  }
  const r = await insertOffer(companyId!, g.user.id, fields)
  if ('error' in r)
    return r.missingTable
      ? offerDbError('sales_offers does not exist')
      : NextResponse.json({ error: r.error }, { status: 409 })
  return NextResponse.json({ id: r.id, number: r.number })
}

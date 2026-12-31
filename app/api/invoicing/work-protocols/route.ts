import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { protocolFieldsFromBody, protocolNumber } from '@/lib/invoicing/work-protocols'
import type { OfferItem } from '@/lib/invoicing/offers'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

const LIST = 'id, offer_id, number, status, work_date, buyer_name, vehicle, photos, works, created_at'

/** GET /api/invoicing/work-protocols?company_id=…[&offer_id=…] — protokoły odbioru firmy (najnowsze na górze). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  let q = createServiceRoleClient().from('work_protocols').select(LIST).eq('company_id', companyId!)
  const offerId = sp.get('offer_id')
  if (offerId) q = q.eq('offer_id', offerId)
  const { data, error } = await allRows(
    q.order('work_date', { ascending: false }).order('number_seq', { ascending: false }),
  )
  if (error) return dbError(error.message)
  return NextResponse.json({ protocols: data ?? [] })
}

/**
 * POST /api/invoicing/work-protocols { company_id, offer_id? } — nowy protokół (PO/n/rok).
 * Z oferty przepisujemy klienta, auto i pozycje (jako prace do odhaczenia).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'offers', true)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const fields = protocolFieldsFromBody(body)
  if ('error' in fields) return NextResponse.json({ error: fields.error }, { status: 400 })

  let offerId: string | null = null
  if (typeof body.offer_id === 'string' && body.offer_id) {
    const { data: o } = await supabase.from('sales_offers').select('*').eq('id', body.offer_id).maybeSingle()
    if (!o || o.company_id !== companyId) return apiError(404, 'offer_not_found')
    offerId = o.id as string
    fields.buyer_name ??= o.buyer_name
    fields.buyer_phone ??= o.buyer_phone
    fields.buyer_email ??= o.buyer_email
    if (!('vehicle' in fields)) fields.vehicle = o.vehicle ?? null
    if (!('works' in fields))
      fields.works = ((o.items ?? []) as OfferItem[]).map(i => ({ name: i.name, done: false, note: null }))
  }

  const workDate = typeof fields.work_date === 'string' ? fields.work_date : todayInCountry()
  const year = Number(workDate.slice(0, 4))
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: last } = await supabase
      .from('work_protocols')
      .select('number_seq')
      .eq('company_id', companyId!)
      .eq('number_year', year)
      .order('number_seq', { ascending: false })
      .limit(1)
      .maybeSingle()
    const seq = ((last?.number_seq as number | undefined) ?? 0) + 1
    const { data, error } = await supabase
      .from('work_protocols')
      .insert({
        ...fields,
        work_date: workDate,
        company_id: companyId,
        offer_id: offerId,
        number: protocolNumber(seq, year),
        number_seq: seq,
        number_year: year,
        created_by: g.user.id,
      })
      .select('id, number')
      .single()
    if (!error) return NextResponse.json({ id: data.id, number: data.number })
    if (!/duplicate key/i.test(safeErrorText(error.message))) return dbError(error.message)
  }
  return NextResponse.json({ error: 'Nie udało się nadać numeru protokołu, spróbuj ponownie' }, { status: 409 })
}

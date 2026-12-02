import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'

export const dynamic = 'force-dynamic'

/**
 * POST /api/tenders/marks { company_id, tender_id, status: 'watch'|'bid'|'hidden'|null } — oznaczenie przetargu w firmie.
 * { company_id, tender_id, offer_id } — przypina szkic oferty do przetargu i oznacza go „Obserwuj” (albo zostawia „Składamy ofertę”).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  const tenderId = typeof body.tender_id === 'string' ? body.tender_id : ''
  if (!/^[0-9a-f-]{36}$/i.test(tenderId)) return NextResponse.json({ error: 'Brak przetargu' }, { status: 400 })
  const db = createServiceRoleClient()
  if (typeof body.offer_id === 'string') {
    const { data: offer } = await db.from('sales_offers').select('id, company_id').eq('id', body.offer_id).maybeSingle()
    if (!offer || offer.company_id !== companyId) return NextResponse.json({ error: 'Nie znaleziono oferty' }, { status: 404 })
    const { data: cur } = await db.from('public_tender_marks').select('status').eq('company_id', companyId!).eq('tender_id', tenderId).maybeSingle()
    const next = cur?.status === 'bid' ? 'bid' : 'watch'
    const { error } = await db
      .from('public_tender_marks')
      .upsert({ company_id: companyId, tender_id: tenderId, status: next, offer_id: offer.id, created_by: g.user.id, updated_at: new Date().toISOString() }, { onConflict: 'company_id,tender_id' })
    if (error) return dbError(error.message)
    return NextResponse.json({ ok: true, status: next, offer_id: offer.id })
  }
  const status = body.status
  if (status === null || status === '') {
    // Przetarg z plikami albo ofertą zostaje w „Obserwuję”, żeby nie zgubić załączników i powiązania z ofertą
    const { data: cur } = await db.from('public_tender_marks').select('offer_id, files').eq('company_id', companyId!).eq('tender_id', tenderId).maybeSingle()
    if (cur && (cur.offer_id || (Array.isArray(cur.files) && cur.files.length))) {
      const { error } = await db.from('public_tender_marks').update({ status: 'watch', updated_at: new Date().toISOString() }).eq('company_id', companyId!).eq('tender_id', tenderId)
      if (error) return dbError(error.message)
      return NextResponse.json({ ok: true, status: 'watch', kept: true })
    }
    const { error } = await db.from('public_tender_marks').delete().eq('company_id', companyId!).eq('tender_id', tenderId)
    if (error) return dbError(error.message)
    return NextResponse.json({ ok: true, status: null })
  }
  if (status !== 'watch' && status !== 'bid' && status !== 'hidden') return NextResponse.json({ error: 'Nieznany status' }, { status: 400 })
  const { error } = await db
    .from('public_tender_marks')
    .upsert({ company_id: companyId, tender_id: tenderId, status, created_by: g.user.id, updated_at: new Date().toISOString() }, { onConflict: 'company_id,tender_id' })
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true, status })
}

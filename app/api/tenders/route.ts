import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { CONSTRUCTION_CATEGORIES, PROVINCES, TENDER_CATEGORIES } from '@/lib/tenders/catalog'
import type { TenderAttachment } from '@/lib/tenders/attachments'
import { TENDER_LIST_COLUMNS, deadlineRange, safeSearch, type TenderListRow } from '@/lib/tenders/query'

export const dynamic = 'force-dynamic'

const PAGE = 40

/**
 * GET /api/tenders?company_id=…&tab=active|watch|results&category=…|construction|all&province=…&q=…
 *   &deadline=all|7|14|30|later&value_min=&value_max=&source=bzp|ted&sort=deadline|published|value|result&page=0
 * Przetargi publiczne (wspólna lista dla wszystkich firm) z oznaczeniami firmy (obserwuję / składamy ofertę / ukryty).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  const db = createServiceRoleClient()

  const { data: markRows } = await db.from('public_tender_marks').select('tender_id, status, offer_id, files').eq('company_id', companyId!)
  const markList = (markRows ?? []) as { tender_id: string; status: 'watch' | 'bid' | 'hidden'; offer_id: string | null; files: TenderAttachment[] | null }[]
  const marks = new Map(markList.map(m => [m.tender_id, m.status]))
  const filesOf = new Map(markList.map(m => [m.tender_id, m.files ?? []]))
  const offerOf = new Map(markList.filter(m => m.offer_id).map(m => [m.tender_id, m.offer_id as string]))
  const tab = sp.get('tab') === 'watch' ? 'watch' : sp.get('tab') === 'results' ? 'results' : 'active'

  let q = db.from('public_tenders').select(TENDER_LIST_COLUMNS, { count: 'exact' })
  if (tab === 'active') {
    const { from, to } = deadlineRange(sp.get('deadline'))
    q = q.eq('kind', 'notice').gte('deadline_at', from).gte('published_at', new Date(Date.now() - 31 * 86_400_000).toISOString())
    if (to) q = q.lte('deadline_at', to)
    const hidden = [...marks].filter(([, s]) => s === 'hidden').map(([id]) => id)
    if (hidden.length && sp.get('show_hidden') !== '1') q = q.not('id', 'in', `(${hidden.slice(0, 300).join(',')})`)
  } else if (tab === 'watch') {
    const ids = [...marks].filter(([, s]) => s !== 'hidden').map(([id]) => id)
    if (!ids.length) return NextResponse.json({ rows: [], total: 0, page: 0, pageSize: PAGE, ...(await syncInfo(db)) })
    q = q.in('id', ids.slice(0, 500))
  } else {
    q = q.not('result_winner', 'is', null)
  }

  const category = sp.get('category') ?? 'construction'
  if (category === 'construction') q = q.or(`category.in.(${CONSTRUCTION_CATEGORIES.join(',')}),order_type.eq.works`)
  else if (TENDER_CATEGORIES.some(c => c.key === category)) q = q.eq('category', category)

  const province = sp.get('province')
  if (province && PROVINCES.includes(province)) q = q.eq('buyer_province', province)
  const source = sp.get('source')
  if (source === 'bzp' || source === 'ted') q = q.eq('source', source)
  const search = safeSearch(sp.get('q'))
  if (search) q = q.or(`title.ilike.*${search}*,buyer_name.ilike.*${search}*,buyer_city.ilike.*${search}*,description.ilike.*${search}*`)
  const vmin = Number(sp.get('value_min'))
  const vmax = Number(sp.get('value_max'))
  const valueCol = tab === 'results' ? 'result_price' : 'value_amount'
  if (vmin > 0) q = q.gte(valueCol, vmin)
  if (vmax > 0) q = q.lte(valueCol, vmax)

  const sort = sp.get('sort') ?? (tab === 'results' ? 'result' : 'deadline')
  if (sort === 'published') q = q.order('published_at', { ascending: false })
  else if (sort === 'value') q = q.order(valueCol, { ascending: false, nullsFirst: false })
  else if (sort === 'result') q = q.order('result_published_at', { ascending: false, nullsFirst: false })
  else q = q.order('deadline_at', { ascending: true, nullsFirst: false })
  q = q.order('id')

  const page = Math.max(0, Math.floor(Number(sp.get('page')) || 0))
  const { data, error, count } = await q.range(page * PAGE, page * PAGE + PAGE - 1)
  if (error) return dbError(error.message)
  // Szkice ofert przygotowane z przetargu (link „Twoja oferta”)
  const offerIds = [...new Set(((data ?? []) as unknown as TenderListRow[]).map(r => offerOf.get(r.id)).filter(Boolean) as string[])]
  const offers = new Map<string, { id: string; number: string; status: string }>()
  if (offerIds.length) {
    const { data: o } = await db.from('sales_offers').select('id, number, status').eq('company_id', companyId!).in('id', offerIds)
    for (const x of (o ?? []) as { id: string; number: string; status: string }[]) offers.set(x.id, x)
  }
  const rows = ((data ?? []) as unknown as TenderListRow[]).map(r => {
    const oid = offerOf.get(r.id)
    return { ...r, mark: marks.get(r.id) ?? null, offer: oid ? (offers.get(oid) ?? null) : null, files: filesOf.get(r.id) ?? [] }
  })
  return NextResponse.json({ rows, total: count ?? rows.length, page, pageSize: PAGE, ...(await syncInfo(db)) })
}

async function syncInfo(db: ReturnType<typeof createServiceRoleClient>) {
  const { data } = await db.from('public_tender_sync').select('source, last_run_at').neq('source', 'manual')
  const times = ((data ?? []) as { last_run_at: string | null }[]).map(r => r.last_run_at).filter(Boolean) as string[]
  return { lastSyncAt: times.sort().pop() ?? null }
}

import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { CATEGORY_LABEL, CONSTRUCTION_CATEGORIES, PROVINCES, TENDER_CATEGORIES } from '@/lib/tenders/catalog'
import { OUTCOME_LABEL, archiveStats, isArchived, priceDiff, tenderOutcome, toCsv, type ArchiveStats } from '@/lib/tenders/archive'
import type { TenderAttachment } from '@/lib/tenders/attachments'
import { TENDER_LIST_COLUMNS, deadlineRange, safeSearch, type TenderListRow } from '@/lib/tenders/query'

export const dynamic = 'force-dynamic'

const PAGE = 40

/**
 * GET /api/tenders?company_id=…&tab=active|watch|results|archive|hidden&format=csv (tylko archiwum)&category=…|construction|all&province=…&q=…
 *   &deadline=all|7|14|30|later&value_min=&value_max=&source=bzp|ted&sort=deadline|published|value|result&page=0
 * Przetargi publiczne (wspólna lista dla wszystkich firm) z oznaczeniami firmy (obserwuję / składamy ofertę / ukryty).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  const db = createServiceRoleClient()

  const { data: markRows } = await db.from('public_tender_marks').select('tender_id, status, offer_id, files, outcome, our_price').eq('company_id', companyId!)
  const markList = (markRows ?? []) as MarkRow[]
  const markOf = new Map(markList.map(m => [m.tender_id, m]))
  const marks = new Map(markList.map(m => [m.tender_id, m.status]))
  const offerOf = new Map(markList.filter(m => m.offer_id).map(m => [m.tender_id, m.offer_id as string]))
  const tabParam = sp.get('tab')
  const tab = (['watch', 'results', 'archive', 'hidden'] as const).find(t => t === tabParam) ?? 'active'
  const csv = sp.get('format') === 'csv' && tab === 'archive'

  // Złożone oferty (Składamy ofertę albo szkic oferty z przetargu) po terminie lub wyniku → Archiwum, a nie Obserwowane
  const visible = markList.filter(m => m.status !== 'hidden')
  const bidIds = visible.filter(m => m.status === 'bid' || m.offer_id).map(m => m.tender_id)
  const archived = new Set<string>()
  if (bidIds.length && (tab === 'watch' || tab === 'archive')) {
    const { data: t } = await db.from('public_tenders').select('id, deadline_at, result_winner, result_status').in('id', bidIds.slice(0, 500))
    for (const x of (t ?? []) as { id: string; deadline_at: string | null; result_winner: string | null; result_status: string | null }[])
      if (isArchived(x, markOf.get(x.id)?.outcome)) archived.add(x.id)
  }
  const empty = async () => NextResponse.json({ rows: [], total: 0, page: 0, pageSize: PAGE, ...(await syncInfo(db)) })

  let q = db.from('public_tenders').select(TENDER_LIST_COLUMNS, { count: 'exact' })
  if (tab === 'active') {
    const { from, to } = deadlineRange(sp.get('deadline'))
    q = q.eq('kind', 'notice').gte('deadline_at', from).gte('published_at', new Date(Date.now() - 31 * 86_400_000).toISOString())
    if (to) q = q.lte('deadline_at', to)
    const hidden = [...marks].filter(([, s]) => s === 'hidden').map(([id]) => id)
    if (hidden.length && sp.get('show_hidden') !== '1') q = q.not('id', 'in', `(${hidden.slice(0, 300).join(',')})`)
  } else if (tab === 'watch' || tab === 'archive' || tab === 'hidden') {
    const ids =
      tab === 'hidden'
        ? markList.filter(m => m.status === 'hidden').map(m => m.tender_id)
        : tab === 'archive'
          ? [...archived]
          : visible.map(m => m.tender_id).filter(id => !archived.has(id))
    if (!ids.length) return csv ? csvResponse([]) : empty()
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
  else q = q.order('deadline_at', { ascending: tab !== 'archive', nullsFirst: false })
  q = q.order('id')

  const page = csv ? 0 : Math.max(0, Math.floor(Number(sp.get('page')) || 0))
  const size = csv ? 1000 : PAGE
  const { data, error, count } = await q.range(page * size, page * size + size - 1)
  if (error) return dbError(error.message)
  const list = (data ?? []) as unknown as TenderListRow[]
  // Szkice ofert przygotowane z przetargu (link „Twoja oferta” i nasza cena w archiwum)
  const offers = await loadOffers(db, companyId!, list.map(r => offerOf.get(r.id)))
  const company = tab === 'archive' ? await loadCompany(db, companyId!) : null
  const rows = list.map(r => withMark(r, markOf.get(r.id), offers, company))
  if (csv) return csvResponse(rows)

  let stats: ArchiveStats | null = null
  if (tab === 'archive' && company) {
    // Statystyki z całego archiwum firmy (niezależnie od strony i filtrów)
    const { data: all } = await db.from('public_tenders').select(TENDER_LIST_COLUMNS).in('id', [...archived].slice(0, 500))
    const allRows = (all ?? []) as unknown as TenderListRow[]
    const allOffers = await loadOffers(db, companyId!, allRows.map(r => offerOf.get(r.id)))
    stats = archiveStats(
      allRows.map(r => withMark(r, markOf.get(r.id), allOffers, company)).map(r => ({ outcome: r.outcome!, our_price: r.our_price ?? null, winner_price: r.result_price })),
    )
  }
  return NextResponse.json({ rows, total: count ?? rows.length, page, pageSize: PAGE, stats, ...(await syncInfo(db)) })
}

type MarkRow = {
  tender_id: string
  status: 'watch' | 'bid' | 'hidden'
  offer_id: string | null
  files: TenderAttachment[] | null
  outcome: 'won' | 'lost' | 'cancelled' | null
  our_price: number | null
}
type OfferInfo = { id: string; number: string; status: string; gross_total: number | null }
type Db = ReturnType<typeof createServiceRoleClient>

async function loadOffers(db: Db, companyId: string, ids: (string | undefined)[]) {
  const offerIds = [...new Set(ids.filter(Boolean) as string[])]
  const offers = new Map<string, OfferInfo>()
  if (offerIds.length) {
    const { data: o } = await db.from('sales_offers').select('id, number, status, gross_total').eq('company_id', companyId).in('id', offerIds)
    for (const x of (o ?? []) as OfferInfo[]) offers.set(x.id, x)
  }
  return offers
}

async function loadCompany(db: Db, companyId: string) {
  const { data } = await db.from('companies').select('name, nip').eq('id', companyId).maybeSingle()
  return (data ?? {}) as { name?: string | null; nip?: string | null }
}

function withMark(r: TenderListRow, m: MarkRow | undefined, offers: Map<string, OfferInfo>, company: { name?: string | null; nip?: string | null } | null): TenderListRow {
  const offer = m?.offer_id ? (offers.get(m.offer_id) ?? null) : null
  const row: TenderListRow = { ...r, mark: m?.status ?? null, offer: offer ? { id: offer.id, number: offer.number, status: offer.status } : null, files: m?.files ?? [] }
  if (!company) return row
  const o = tenderOutcome(m?.outcome, r, company)
  const ourPrice = m?.our_price != null ? Number(m.our_price) : offer?.gross_total != null ? Number(offer.gross_total) : null
  return { ...row, outcome: o.outcome, outcome_auto: o.auto, our_price: ourPrice, our_price_saved: m?.our_price != null }
}

function csvResponse(rows: TenderListRow[]) {
  const d = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pl-PL') : '')
  const body = toCsv(
    ['Przedmiot', 'Zamawiający', 'Miasto', 'Województwo', 'Kategoria', 'Źródło', 'Nr ogłoszenia', 'Termin składania', 'Gdzie składaliśmy (platforma)', 'Nasza oferta', 'Nasza cena brutto', 'Wynik', 'Zwycięzca', 'Cena zwycięzcy', 'Różnica do zwycięzcy %', 'Liczba ofert', 'Data wyniku'],
    rows.map(r => [
      r.title,
      r.buyer_name,
      r.buyer_city,
      r.buyer_province,
      r.category ? (CATEGORY_LABEL[r.category] ?? r.category) : '',
      r.source === 'ted' ? 'TED' : 'BZP',
      r.source_id,
      d(r.deadline_at),
      r.submission_url || r.procedure_url || r.notice_url,
      r.offer?.number ?? '',
      r.our_price ?? '',
      r.outcome ? OUTCOME_LABEL[r.outcome] : '',
      r.result_winner,
      r.result_price ?? '',
      priceDiff(r.our_price, r.result_price) ?? '',
      r.result_offers ?? '',
      d(r.result_published_at),
    ]),
  )
  return new NextResponse(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="przetargi-archiwum-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  })
}

async function syncInfo(db: Db) {
  const { data } = await db.from('public_tender_sync').select('source, last_run_at').neq('source', 'manual')
  const times = ((data ?? []) as { last_run_at: string | null }[]).map(r => r.last_run_at).filter(Boolean) as string[]
  return { lastSyncAt: times.sort().pop() ?? null }
}

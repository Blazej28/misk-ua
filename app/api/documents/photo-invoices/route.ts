import { NextRequest, NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { promotePendingPhotoPurchases } from '@/lib/documents/photo-purchase'
import { draftPendingPhotoSales, settledPeriods } from '@/lib/documents/photo-review'

export const dynamic = 'force-dynamic'
// W tle: odczyt AI zaległych zdjęć faktur (zakupy i sprzedaż)
export const maxDuration = 120

export type PhotoReviewStatus = 'waiting' | 'reading' | 'error' | 'to_review' | 'approved'

/**
 * GET /api/documents/photo-invoices?companyId=…&kind=sales|cost[&recent=1]
 * Przegląd dokumentów ze zdjęć (WhatsApp, „Moje dokumenty”, e-mail): kto dodał, skąd, kiedy, co odczytano, status
 * i do którego miesiąca trafi (z informacją, czy ten okres jest już rozliczony).
 * - sales: zdjęcia faktur sprzedaży bez faktury w aplikacji albo ze szkicem czekającym na zatwierdzenie,
 * - cost: zdjęcia faktur / paragonów nieodczytane albo odczytane i czekające na zatwierdzenie.
 * recent=1 dokłada zatwierdzone w ostatnich 30 dniach (także automatycznie, przy pewnym odczycie).
 * Otwarcie listy uruchamia w tle odczyt zaległych. Duble i faktury zastąpione przez KSeF są pominięte.
 */
export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams
  const companyId = sp.get('companyId')
  const kind = sp.get('kind') === 'cost' ? 'cost' : 'sales'
  const recent = sp.get('recent') === '1'
  const g = await requireCompanyAccess(companyId, { view: kind === 'sales' ? 'invoices' : 'documents' })
  if (g.error) return g.error
  const sb = createServiceRoleClient()
  const since = new Date(Date.now() - 180 * 86_400_000).toISOString()
  const recentSince = new Date(Date.now() - 30 * 86_400_000).toISOString()
  let q = sb
    .from('documents')
    .select(
      'id, created_at, source, file_url, mime_type, document_type, ai_invoice_number, doc_date, counterparty, ai_contractor_nip, amount, currency, payment_method, uploaded_by, sales_invoice_id, ksef_invoice_id, superseded_at, purchase_ai_at, purchase_ai_error, photo_draft_at, photo_draft_error, photo_doubts, photo_reviewed_at, photo_reviewed_by, sales_invoice:sales_invoices(id, status, number, issue_date, sale_date, gross_total, currency, buyer_name)',
    )
    .eq('company_id', companyId!)
    .in('document_type', kind === 'sales' ? ['sales_invoice'] : ['cost_invoice', 'receipt'])
    .is('duplicate_of', null)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(150)
  if (!recent) q = q.is('superseded_at', null)
  const { data, error } = await q
  if (error) {
    console.error('[photo-invoices]', error.message)
    return NextResponse.json({ documents: [] }, { headers: { 'Cache-Control': 'no-store' } })
  }
  const docs = data ?? []

  // Zakupy: faktury odczytane ze zdjęć (czekające na zatwierdzenie albo zatwierdzone)
  const ksefIds = kind === 'cost' ? docs.map(d => d.ksef_invoice_id).filter((x): x is string => !!x) : []
  const { data: purchases } = ksefIds.length
    ? await sb
        .from('ksef_imported_invoices')
        .select(
          'id, invoice_number, seller_name, issue_date, gross_amount, currency, photo_review_status, photo_reviewed_at, description_status',
        )
        .in('id', ksefIds)
    : { data: [] }
  const purchaseById = new Map((purchases ?? []).map(p => [p.id as string, p]))

  type SalesJoin = {
    id: string
    status: string
    number: string | null
    issue_date: string | null
    sale_date: string | null
    gross_total: number | null
    currency: string | null
    buyer_name: string | null
  } | null
  const rows = []
  for (const d of docs) {
    const sale = d.sales_invoice as unknown as SalesJoin
    const purchase = d.ksef_invoice_id ? (purchaseById.get(d.ksef_invoice_id) ?? null) : null
    let status: PhotoReviewStatus
    let invoiceId: string | null = null
    let number = d.ai_invoice_number as string | null
    let counterparty = d.counterparty as string | null
    let issueDate = d.doc_date as string | null
    let saleDate: string | null = null
    let gross = d.amount as number | string | null
    let currency = d.currency as string | null
    let readError: string | null = null
    if (kind === 'sales') {
      if (sale) {
        if (sale.status !== 'draft' && !(recent && d.photo_reviewed_at && d.photo_reviewed_at >= recentSince)) continue
        status = sale.status === 'draft' ? 'to_review' : 'approved'
        invoiceId = sale.id
        number = sale.number ?? number
        counterparty = sale.buyer_name ?? counterparty
        issueDate = sale.issue_date ?? issueDate
        saleDate = sale.sale_date
        gross = sale.gross_total ?? gross
        currency = sale.currency ?? currency
      } else if (d.superseded_at || d.ksef_invoice_id) continue
      else {
        readError = d.photo_draft_error as string | null
        status = readError ? 'error' : d.photo_draft_at ? 'reading' : 'waiting'
      }
    } else {
      if (d.ksef_invoice_id) {
        // Faktura z KSeF albo stary zakup (przed zatwierdzaniem) – nie dotyczy przeglądu
        if (!purchase?.photo_review_status) continue
        if (
          purchase.photo_review_status === 'approved' &&
          !(recent && purchase.photo_reviewed_at && purchase.photo_reviewed_at >= recentSince)
        )
          continue
        status = purchase.photo_review_status === 'pending' ? 'to_review' : 'approved'
        invoiceId = purchase.id
        number = purchase.invoice_number ?? number
        counterparty = purchase.seller_name ?? counterparty
        issueDate = purchase.issue_date ?? issueDate
        gross = purchase.gross_amount ?? gross
        currency = purchase.currency ?? currency
      } else if (d.superseded_at) continue
      else {
        readError = d.purchase_ai_error as string | null
        status = readError ? 'error' : d.purchase_ai_at ? 'reading' : 'waiting'
      }
    }
    rows.push({
      id: d.id,
      created_at: d.created_at,
      source: d.source,
      file_url: d.file_url,
      mime_type: d.mime_type ?? null,
      document_type: d.document_type,
      payment_method: d.payment_method,
      uploaded_by: d.uploaded_by,
      number,
      counterparty,
      issue_date: issueDate,
      sale_date: saleDate,
      gross,
      currency,
      status,
      invoice_id: invoiceId,
      error: readError,
      doubts: Array.isArray(d.photo_doubts) ? (d.photo_doubts as string[]) : null,
      reviewed_at: d.photo_reviewed_at,
      reviewed_by: d.photo_reviewed_by,
      month: (saleDate ?? issueDate)?.slice(0, 7) ?? null,
    })
  }

  // Kto dodał / zatwierdził
  const userIds = [
    ...new Set(rows.flatMap(r => [r.uploaded_by, r.reviewed_by]).filter((x): x is string => !!x && x !== 'auto')),
  ]
  const { data: users } = userIds.length
    ? await sb.from('users').select('id, name, email').in('id', userIds)
    : { data: [] }
  const userName = new Map(
    (users ?? []).map(u => [u.id as string, (u.name as string | null) || (u.email as string | null) || 'użytkownik']),
  )
  // Okres rozliczony? (tylko dla czekających)
  const months = rows.filter(r => r.status !== 'approved' && r.month).map(r => r.month as string)
  const settled = await settledPeriods(companyId!, months, sb).catch(() => ({}) as Record<string, never>)

  if (kind === 'cost' && rows.some(r => r.status === 'waiting' || r.status === 'error'))
    after(() => promotePendingPhotoPurchases({ companyId: companyId!, max: 5 }).then(() => undefined))
  if (kind === 'sales' && rows.some(r => r.status === 'waiting' || r.status === 'error'))
    after(() =>
      draftPendingPhotoSales({ companyId: companyId!, max: 4, deadline: Date.now() + 100_000 }).then(() => undefined),
    )

  return NextResponse.json(
    {
      documents: rows.map(r => ({
        ...r,
        uploaded_by_name: r.uploaded_by ? (userName.get(r.uploaded_by) ?? null) : null,
        reviewed_by_name:
          r.reviewed_by === 'auto'
            ? 'automatycznie (odczyt pewny)'
            : r.reviewed_by
              ? (userName.get(r.reviewed_by) ?? null)
              : null,
        settled:
          r.month && r.status !== 'approved'
            ? ((settled as Record<string, { code: string; label: string }[]>)[r.month] ?? [])
            : [],
      })),
      canInvoice: g.access.permissions.includes('invoices'),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

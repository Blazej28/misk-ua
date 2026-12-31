import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { ensureKsefExchangeRatesQuietly } from '@/lib/ksef/exchange-rates'
import { supplierDescription } from '@/lib/ksef/supplier-desc'
import { fetchAll, fetchAllByKey, allRows, PAGE_SIZE } from '@/lib/supabase/fetch-all'
import { NextRequest, NextResponse, after } from 'next/server'
import { startPendingPurchaseApprovalsQuietly } from '@/lib/approvals/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { invoiceSearchOr } from '@/lib/invoicing/search-filter'
import { quickScanQuietly, warningsForInvoices } from '@/lib/hr/person-overlap/server'
import { todayPl } from '@/lib/czuwanie/server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/ksef/invoices?companyId=…&page=&pageSize=&search=&subjectType=&status=&dateFrom=&dateTo=&sortBy=&sortOrder=
 * Lista faktur zaimportowanych z KSeF (tabela ksef_imported_invoices) dla zakładki
 * „Zaimportowane z KSeF”. Dane czytamy z bazy, nie z API KSeF.
 * group=seller: bez stronicowania (wszystkie), według kontrahenta, w grupie od najbliższego terminu płatności
 * (widok „do zapłaty” na liście zakupów).
 * origin=ksef|photo|email (źródło), addedBy=<id osoby>|none (kto dodał; none = pobrane z KSeF),
 * rejected=1: tylko odrzucone (kosz „Odrzucone”); domyślnie odrzucone i ukryte są pominięte.
 * payRequested=1: tylko „zlecone do zapłaty” i jeszcze niezapłacone (zlecił administrator / pracownik, płaci właściciel).
 * seller=<NIP>|n:<nazwa>: tylko faktury tego sprzedawcy (szybki filtr „Dostawca” na liście zakupów).
 * sellers=1: w odpowiedzi lista sprzedawców z wybranego okresu (do tego filtra).
 * search: każde słowo w numerze, nazwie, NIP lub nr KSeF; NIP także z kreskami / „PL”.
 */
const SORTABLE = new Set([
  'issue_date',
  'invoice_number',
  'gross_amount',
  'net_amount',
  'seller_name',
  'buyer_name',
  'imported_at',
  'due_date',
])

/** Rozstrzygnięcie remisów, żeby kolejność nie zmieniała się przy każdym wejściu (i stronicowanie nie gubiło faktur). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function withTiebreak(q: any, sortBy: string, ascending: boolean) {
  if (sortBy !== 'issue_date') q = q.order('issue_date', { ascending, nullsFirst: false })
  if (sortBy !== 'invoice_number') q = q.order('invoice_number', { ascending, nullsFirst: false })
  return q.order('id', { ascending })
}

export async function GET(request: NextRequest) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')

  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId') || sp.get('company_id')
  if (!companyId) return apiError(400, 'company_missing')
  if (!(await canAccessCompany(user, companyId, { view: 'accounting' }))) {
    return apiError(403, 'company_forbidden')
  }

  const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1)
  const pageSize = Math.min(200, Math.max(1, parseInt(sp.get('pageSize') || '25', 10) || 25))
  const sortBy = SORTABLE.has(sp.get('sortBy') || '') ? (sp.get('sortBy') as string) : 'issue_date'
  const ascending = sp.get('sortOrder') === 'asc'

  const supabase = createServiceRoleClient()

  const categoryParam = sp.get('category')
  let splitIds: string[] = []
  if (categoryParam && categoryParam !== 'all' && categoryParam !== 'none') {
    if (!/^[0-9a-f-]{36}$/i.test(categoryParam)) return NextResponse.json({ error: 'Zła kategoria' }, { status: 400 })
    const { data } = await allRows(
      supabase
        .from('invoice_line_allocations')
        .select('invoice_id')
        .eq('company_id', companyId)
        .eq('category_id', categoryParam),
    )
    splitIds = [...new Set((data ?? []).map(r => r.invoice_id as string))]
  }

  const origin = sp.get('origin')
  const addedBy = sp.get('addedBy')
  if (addedBy && addedBy !== 'none' && !/^[0-9a-f-]{36}$/i.test(addedBy))
    return NextResponse.json({ error: 'Zła osoba' }, { status: 400 })
  // Faktury przekazane mailem: zdjęcie/PDF zapisane w dokumentach ze źródłem „email”
  let emailDocIds: string[] = []
  if (origin === 'photo' || origin === 'email') {
    const { data } = await allRows(
      supabase.from('documents').select('id').eq('company_id', companyId).eq('source', 'email'),
    )
    emailDocIds = (data ?? []).map(r => r.id as string)
  }

  // Wspólne filtry dla listy i podsumowania
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyFilters = (q: any) => {
    q = q.eq('company_id', companyId)
    q =
      sp.get('rejected') === '1' ? q.eq('review_status', 'rejected') : q.not('review_status', 'in', '(hidden,rejected)')
    // Zakup ze zdjęcia czeka na zatwierdzenie dodającego (sekcja „ze zdjęć” nad listą): na liście i w miesiącu dopiero po zatwierdzeniu
    if (sp.get('photoReview') !== 'all') q = q.or('photo_review_status.is.null,photo_review_status.neq.pending')
    if (origin === 'ksef') q = q.or('origin.is.null,origin.eq.ksef')
    else if (origin === 'misk') q = q.eq('origin', 'misk')
    else if (origin === 'photo') {
      q = q.eq('origin', 'photo')
      if (emailDocIds.length) q = q.or(`document_id.is.null,document_id.not.in.(${emailDocIds.join(',')})`)
    } else if (origin === 'email')
      q = emailDocIds.length
        ? q.eq('origin', 'photo').in('document_id', emailDocIds)
        : q.eq('id', '00000000-0000-0000-0000-000000000000')
    if (addedBy === 'none') q = q.is('submitted_by', null)
    else if (addedBy) q = q.eq('submitted_by', addedBy)
    const subjectType = sp.get('subjectType')
    if (subjectType && subjectType !== 'all') q = q.eq('subject_type', subjectType)
    const status = sp.get('status')
    if (status && status !== 'all') q = q.eq('status', status)
    if (sp.get('payment') === 'unpaid') q = q.neq('payment_status', 'paid')
    // „Po terminie”: jak licznik zaległych zakupów (/api/client/purchases-due)
    if (sp.get('payment') === 'overdue')
      q = q.neq('payment_status', 'paid').gt('gross_amount', 0).lt('due_date', todayPl())
    // „Zlecone do zapłaty”: zlecone przez administratora / pracownika, jeszcze niezapłacone (wszystkie miesiące)
    if (sp.get('payRequested') === '1') q = q.not('pay_requested_at', 'is', null).neq('payment_status', 'paid')
    // Karta bez pokrycia na wyciągu: do zwrotu płacącemu
    if (sp.get('refund') === '1') q = q.eq('refund_status', 'to_refund')
    if (sp.get('refund') === '2') q = q.eq('refund_status', 'refunded')
    // „Prywatne zakupy”: zakupy z pieniędzy firmy do zwrotu przez osobę (wszystkie miesiące)
    if (sp.get('refund') === '3') q = q.not('private_status', 'is', null)
    // Akceptacja: pending | approved | rejected
    const approval = sp.get('approval')
    if (approval && ['pending', 'approved', 'rejected'].includes(approval)) q = q.eq('approval_status', approval)
    // id kategorii trafia do filtra .or() – tylko poprawny UUID (inaczej filtr pominięty)
    const rawCategory = sp.get('category')
    const category =
      rawCategory && (rawCategory === 'none' || rawCategory === 'all' || /^[0-9a-f-]{36}$/i.test(rawCategory))
        ? rawCategory
        : null
    if (category === 'none') q = q.is('category_id', null).eq('cost_split', false)
    else if (category && category !== 'all') {
      // Także faktury podzielone na pozycje, których któraś pozycja ma tę kategorię
      q = splitIds.length
        ? q.or(`and(category_id.eq.${category},cost_split.eq.false),id.in.(${splitIds.join(',')})`)
        : q.eq('category_id', category).eq('cost_split', false)
    }
    const dateFrom = sp.get('dateFrom')
    if (dateFrom) q = q.gte('issue_date', dateFrom)
    const dateTo = sp.get('dateTo')
    if (dateTo) q = q.lte('issue_date', dateTo)
    const searchOr = invoiceSearchOr(
      sp.get('search'),
      ['invoice_number', 'seller_name', 'buyer_name', 'ksef_number'],
      ['seller_nip', 'buyer_nip'],
    )
    if (searchOr) q = q.or(searchOr)
    const seller = sp.get('seller')?.trim()
    if (seller)
      q = seller.startsWith('n:')
        ? q.eq('seller_name', seller.slice(2)).is('seller_nip', null)
        : q.eq('seller_nip', seller)
    return q
  }

  const from = (page - 1) * pageSize
  const grouped = sp.get('group') === 'seller'
  const listQuery = applyFilters(supabase.from('ksef_imported_invoices').select('*', { count: 'exact' }))
  const bySeller = (q: typeof listQuery) =>
    q
      .order('seller_name', { ascending: true, nullsFirst: false })
      .order('due_date', { ascending: true, nullsFirst: false })
      .order('issue_date', { ascending: true })
      .order('invoice_number', { ascending: true })
      .order('id', { ascending: true })
  await ensureKsefExchangeRatesQuietly(companyId)
  // Nowe faktury zakupu (pobrane po utworzeniu ścieżki) trafiają na pasującą ścieżkę akceptacji
  if (sp.get('subjectType') !== 'Subject1') after(() => startPendingPurchaseApprovalsQuietly(companyId))
  // Ta sama osoba w Kadrach i na fakturach: nowe faktury sprawdzane najwyżej co 10 minut (lib/hr/person-overlap)
  if (sp.get('subjectType') === 'Subject2') after(() => quickScanQuietly(companyId))
  const [list, sums] = await Promise.all([
    grouped
      ? bySeller(listQuery).range(0, PAGE_SIZE - 1)
      : // Stała kolejność: przy tej samej dacie (kwocie…) rozstrzyga numer faktury, potem id
        withTiebreak(listQuery.order(sortBy, { ascending, nullsFirst: false }), sortBy, ascending).range(
          from,
          from + pageSize - 1,
        ),
    // Sumy ze wszystkich pasujących faktur, stronami po id (każda strona przez OFFSET czytałaby od nowa poprzednie): PostgREST oddaje najwyżej 1000 wierszy, a dawny limit 10 000
    // po cichu ucinało sumy (audyt architektury 20.12.2026 A-09)
    fetchAllByKey<Record<string, unknown>>(
      (after, size) => {
        const q = applyFilters(
          supabase
            .from('ksef_imported_invoices')
            .select(
              'id, subject_type, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, payment_status, paid_amount',
            ),
        )
          .order('id')
          .limit(size)
        return after ? q.gt('id', after) : q
      },
      'id',
      { max: 100_000 },
    ).then(
      data => ({ data, error: null as string | null }),
      (e: Error) => ({ data: null, error: e.message }),
    ),
  ])

  if (list.error) {
    console.error('[ksef/invoices] list error', list.error)
    return NextResponse.json({ error: 'Nie udało się pobrać faktur' }, { status: 500 })
  }
  // Widok „do zapłaty” sumuje kwoty kontrahenta z tej listy, więc musi mieć wszystkie faktury, nie pierwszy 1000
  if (grouped && list.data && (list.count ?? 0) > list.data.length) {
    try {
      const first = list.data.length
      list.data.push(
        ...(await fetchAll((a, b) =>
          bySeller(applyFilters(supabase.from('ksef_imported_invoices').select('*'))).range(first + a, first + b),
        )),
      )
    } catch (e) {
      console.error('[ksef/invoices] grouped list error', (e as Error).message)
      return NextResponse.json({ error: 'Nie udało się pobrać faktur' }, { status: 500 })
    }
  }
  // Błąd sum to nie „0 zł” (A-10): lepiej komunikat niż zaniżone kwoty
  if (sums.error) {
    console.error('[ksef/invoices] sums error', sums.error)
    return NextResponse.json({ error: 'Nie udało się policzyć sum faktur – spróbuj ponownie' }, { status: 503 })
  }

  const totalCount = list.count ?? 0
  const summary = {
    totalCount,
    totalNet: 0,
    totalVat: 0,
    totalGross: 0,
    totalSales: 0,
    totalPurchases: 0,
    totalUnpaid: 0,
  }
  type SumRow = {
    subject_type: string
    net_amount: number
    vat_amount: number
    gross_amount: number
    net_pln: number | null
    vat_pln: number | null
    gross_pln: number | null
    payment_status: string | null
    paid_amount: number | null
  }
  for (const r of (sums.data ?? []) as SumRow[]) {
    // Sumy w PLN: faktury walutowe po kursie NBP z dnia roboczego przed wystawieniem
    const gCur = Number(r.gross_amount) || 0
    const gross = Number(r.gross_pln ?? r.gross_amount) || 0
    const fx = gCur ? gross / gCur : 1
    if (r.payment_status !== 'paid') summary.totalUnpaid += Math.max(0, (gCur - (Number(r.paid_amount) || 0)) * fx)
    summary.totalNet += Number(r.net_pln ?? r.net_amount) || 0
    summary.totalVat += Number(r.vat_pln ?? r.vat_amount) || 0
    summary.totalGross += gross
    if (r.subject_type === 'Subject1') summary.totalSales += gross
    else if (r.subject_type === 'Subject2') summary.totalPurchases += gross
  }
  // Zakupy: faktury ze zdjęć bez wersji z KSeF (np. sprzedawca zagraniczny, który nie wystawia w KSeF) to pełne koszty –
  // liczą się w statystykach. Filtry kategorii / płatności / statusu / wyszukiwania dotyczą tylko faktur z KSeF.
  let photoCount = 0
  if (
    sp.get('subjectType') === 'Subject2' &&
    !sp.get('category') &&
    !sp.get('payment') &&
    !sp.get('payRequested') &&
    !sp.get('refund') &&
    !sp.get('search')?.trim() &&
    !origin &&
    !addedBy &&
    sp.get('rejected') !== '1' &&
    (!sp.get('status') || sp.get('status') === 'all')
  ) {
    let dq = supabase
      .from('documents')
      .select('amount, ai_gross_amount, ai_net_amount, ai_vat_amount, doc_date, ai_issue_date, created_at')
      .eq('company_id', companyId)
      .eq('document_type', 'cost_invoice')
      .is('duplicate_of', null)
      .is('ksef_invoice_id', null)
      .is('superseded_at', null)
    const dateFrom = sp.get('dateFrom')
    const dateTo = sp.get('dateTo')
    if (dateFrom) dq = dq.gte('doc_date', dateFrom)
    if (dateTo) dq = dq.lte('doc_date', dateTo)
    const { data: docs } = await allRows(dq)
    for (const d of docs ?? []) {
      const gross = Number(d.ai_gross_amount ?? d.amount) || 0
      const vat = d.ai_vat_amount != null ? Number(d.ai_vat_amount) || 0 : 0
      const net = d.ai_net_amount != null ? Number(d.ai_net_amount) || 0 : gross - vat
      photoCount++
      summary.totalNet += net
      summary.totalVat += vat
      summary.totalGross += gross
      summary.totalPurchases += gross
    }
    summary.totalCount += photoCount
  }
  for (const k of ['totalNet', 'totalVat', 'totalGross', 'totalSales', 'totalPurchases'] as const) {
    summary[k] = Math.round(summary[k] * 100) / 100
  }

  // Kosz „Odrzucone” (liczba w tym samym zakresie dat) i osoby, które dodawały faktury (filtr „Dodano przez”)
  const subjectType = sp.get('subjectType')
  let rq = supabase
    .from('ksef_imported_invoices')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('review_status', 'rejected')
  if (subjectType && subjectType !== 'all') rq = rq.eq('subject_type', subjectType)
  if (sp.get('dateFrom')) rq = rq.gte('issue_date', sp.get('dateFrom'))
  if (sp.get('dateTo')) rq = rq.lte('issue_date', sp.get('dateTo'))
  let subq = supabase
    .from('ksef_imported_invoices')
    .select('submitted_by')
    .eq('company_id', companyId)
    .not('submitted_by', 'is', null)
  if (subjectType && subjectType !== 'all') subq = subq.eq('subject_type', subjectType)
  // Sprzedawcy z tego okresu (filtr „Dostawca”): bez filtrów wyszukiwania i kategorii, żeby lista się nie zawężała
  let sq = supabase
    .from('ksef_imported_invoices')
    .select('seller_name, seller_nip')
    .eq('company_id', companyId)
    .not('review_status', 'in', '(hidden,rejected)')
  if (subjectType && subjectType !== 'all') sq = sq.eq('subject_type', subjectType)
  if (sp.get('dateFrom') && !sp.get('refund')) sq = sq.gte('issue_date', sp.get('dateFrom'))
  if (sp.get('dateTo') && !sp.get('refund')) sq = sq.lte('issue_date', sp.get('dateTo'))
  // Liczba zleconych do zapłaty (przycisk „Zlecone do zapłaty (N)”), bez względu na miesiąc
  let pq = supabase
    .from('ksef_imported_invoices')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .not('pay_requested_at', 'is', null)
    .neq('payment_status', 'paid')
    .not('review_status', 'in', '(hidden,rejected)')
  if (subjectType && subjectType !== 'all') pq = pq.eq('subject_type', subjectType)
  const [rejected, subs, sellerRows, payReq] = await Promise.all([
    rq,
    allRows(subq),
    sp.get('sellers') === '1' ? allRows(sq) : Promise.resolve({ data: null }),
    pq,
  ])
  const sellerMap = new Map<string, { value: string; name: string; nip: string | null; count: number }>()
  for (const r of (sellerRows.data ?? []) as { seller_name: string | null; seller_nip: string | null }[]) {
    const nip = r.seller_nip?.trim() || null
    const name = r.seller_name?.trim() || ''
    if (!nip && !name) continue
    const value = nip ?? `n:${r.seller_name}`
    const cur = sellerMap.get(value)
    if (cur) cur.count++
    else sellerMap.set(value, { value, name: name || nip || '', nip, count: 1 })
  }
  const sellers = [...sellerMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  const subIds = [...new Set((subs.data ?? []).map(r => r.submitted_by as string))]
  const { data: people } = subIds.length
    ? await supabase.from('users').select('id, name, email').in('id', subIds)
    : { data: [] }
  const submitters = (people ?? [])
    .map((u: { id: string; name: string | null; email: string | null }) => ({
      id: u.id,
      name: u.name || u.email || 'Osoba',
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'))

  // Które faktury ze zdjęć przyszły mailem (kolumna „Źródło”)
  const rows = (list.data ?? []) as { origin?: string | null; document_id?: string | null }[]
  const photoDocIds = [
    ...new Set(rows.filter(r => r.origin === 'photo' && r.document_id).map(r => r.document_id as string)),
  ]
  const { data: emailDocs } = photoDocIds.length
    ? await supabase.from('documents').select('id').in('id', photoDocIds).eq('source', 'email')
    : { data: [] }
  const emailSet = new Set((emailDocs ?? []).map((d: { id: string }) => d.id))
  const purchases = subjectType === 'Subject2'
  // Wystawca jest też w Kadrach (umowa / wypłaty) – znaczek „osoba z Kadr” i ostrzeżenie przy płatności
  const personWarnings = purchases
    ? await warningsForInvoices(
        companyId,
        rows.map(r => (r as { id: string }).id),
      ).catch(() => ({}))
    : {}
  const invoices = rows.map(r => {
    const out: Record<string, unknown> =
      r.document_id && emailSet.has(r.document_id) ? { ...r, email_source: true } : { ...r }
    const pw = (personWarnings as Record<string, unknown>)[(r as { id: string }).id]
    if (pw) out.person_warning = pw
    // Kolumna „Opis dostawcy” (lista zakupów): co dostawca sprzedał
    if (purchases) out.supplier_desc = supplierDescription(r as Parameters<typeof supplierDescription>[0])
    return out
  })

  return NextResponse.json({
    rejectedCount: rejected.count ?? 0,
    payRequestedCount: payReq.error ? 0 : (payReq.count ?? 0),
    submitters,
    ...(sp.get('sellers') === '1' && { sellers }),
    invoices,
    pagination: grouped
      ? { page: 1, pageSize: totalCount, totalCount, pageCount: 1 }
      : { page, pageSize, totalCount, pageCount: Math.ceil(totalCount / pageSize) },
    summary: { ...summary, photoCount },
  })
}

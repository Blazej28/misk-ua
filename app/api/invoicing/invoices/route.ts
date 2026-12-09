import { NextRequest, NextResponse } from 'next/server'
import { applyInvoiceProject } from '@/lib/invoicing/projects'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { linkSourceDocs, sourceDocIds } from '@/lib/invoicing/offer-store'
import { linkChargesToInvoice } from '@/lib/przechowalnia/server'
import { ensureKsefExchangeRatesQuietly } from '@/lib/ksef/exchange-rates'
import { withAuthorNames } from '@/lib/invoicing/authorship'
import { buildInvoice, issueInvoice, resolveAdvances, saveItems, type InvoiceInput } from '@/lib/invoicing/invoice-service'
import { prepareInvoiceInput, requestClassificationConfirm } from '@/lib/invoicing/classification-server'
import { invoiceSearchOr } from '@/lib/invoicing/search-filter'

export const dynamic = 'force-dynamic'

const LIST_COLUMNS: string =
  'id, kind, status, number, issue_date, sale_date, due_date, buyer_name, buyer_nip, buyer_tax_id, currency, net_total, vat_total, gross_total, net_pln, vat_pln, gross_pln, payment_status, paid_amount, offset_amount, ksef_status, ksef_number, ksef_error, corrected_invoice_id, project_id, created_at, created_by, issued_by, created_via, approval_status, approval_step, approval_path_id, oss_country'

/** GET /api/invoicing/invoices?company_id=…&q=…&status=…&ksef=…&from=…&to=… — faktury wystawione w aplikacji. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('sales_invoices')
    .select(LIST_COLUMNS + (sp.get('kind') ? ', vat_breakdown, order_total' : ''))
    .eq('company_id', companyId!)
    .order('issue_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(500)
  const status = sp.get('status')
  if (status && status !== 'all') q = q.eq('status', status)
  const kind = sp.get('kind')
  if (kind) q = q.eq('kind', kind)
  const ksef = sp.get('ksef')
  if (ksef === 'oss') q = q.not('oss_country', 'is', null)
  else if (ksef && ksef !== 'all') q = q.eq('ksef_status', ksef).is('oss_country', null)
  const from = sp.get('from')
  if (from) q = q.gte('issue_date', from)
  const to = sp.get('to')
  if (to) q = q.lte('issue_date', to)
  const unpaid = sp.get('payment') === 'unpaid'
  if (unpaid) q = q.neq('payment_status', 'paid').eq('status', 'issued')
  const text = sp.get('q')?.trim()
  if (text) {
    const f = invoiceSearchOr(text, ['number', 'buyer_name', 'ksef_number'], ['buyer_nip'])
    if (f) q = q.or(f)
  }
  const { data, error } = await q
  if (error) return dbError(error.message)
  type Row = { id: string; number: string | null; issue_date: string; ksef_number: string | null; created_by: string | null; issued_by: string | null } & Record<string, unknown>
  let own = (await withAuthorNames((data ?? []) as unknown as Row[])).map(r => ({ ...r, source: 'app' as const }))
  // Zaliczki jeszcze nierozliczone fakturą końcową (do wyboru w formularzu faktury końcowej)
  if (sp.get('unsettled') === '1') {
    const { data: finals } = await supabase
      .from('sales_invoices')
      .select('id, advance_invoices')
      .eq('company_id', companyId!)
      .eq('kind', 'ROZ')
      .neq('status', 'cancelled')
    const except = sp.get('except')
    const used = new Set(
      (finals ?? [])
        .filter(f => f.id !== except)
        .flatMap(f => ((f.advance_invoices ?? []) as { id: string }[]).map(a => a.id)),
    )
    own = own.filter(r => !used.has(r.id))
  }
  if (sp.get('include_ksef') !== '1') return NextResponse.json({ invoices: own })

  // Faktury sprzedaży pobrane z KSeF (wystawione poza aplikacją). Pomijamy te, które
  // wystawiliśmy tutaj i wróciły z KSeF przy pobieraniu (ten sam numer KSeF).
  const wantsKsef = (!status || status === 'all' || status === 'issued') && (!ksef || ksef === 'all' || ksef === 'accepted')
  if (!wantsKsef) return NextResponse.json({ invoices: own })
  await ensureKsefExchangeRatesQuietly(companyId)
  let kq = supabase
    .from('ksef_imported_invoices')
    .select('id, ksef_number, invoice_number, issue_date, buyer_name, buyer_nip, buyer_identifier_value, net_amount, vat_amount, gross_amount, currency, net_pln, vat_pln, gross_pln, payment_status, paid_amount, offset_amount, project_id, imported_at')
    .eq('company_id', companyId!)
    .eq('subject_type', 'Subject1')
    .neq('review_status', 'hidden')
    .order('issue_date', { ascending: false })
    .limit(500)
  if (unpaid) kq = kq.neq('payment_status', 'paid')
  if (from) kq = kq.gte('issue_date', from)
  if (to) kq = kq.lte('issue_date', to)
  if (text) {
    const f = invoiceSearchOr(text, ['invoice_number', 'buyer_name', 'ksef_number'], ['buyer_nip', 'buyer_identifier_value'])
    if (f) kq = kq.or(f)
  }
  // Faktury przeniesione z poprzedniego programu (Archiwum): też na liście, z oznaczeniem „import”
  let aq = supabase
    .from('archived_invoices')
    .select('id, invoice_type, number, issue_date, sale_date, due_date, counterparty_name, counterparty_nip, net_amount, vat_amount, gross_amount, currency, payment_status, paid_amount, offset_amount, ksef_number, created_at')
    .eq('company_id', companyId!)
    .eq('kind', 'sale')
    .order('issue_date', { ascending: false })
    .limit(1000)
  if (unpaid) aq = aq.in('payment_status', ['unpaid', 'partial'])
  if (from) aq = aq.gte('issue_date', from)
  if (to) aq = aq.lte('issue_date', to)
  if (text) {
    const f = invoiceSearchOr(text, ['number', 'counterparty_name', 'ksef_number'], ['counterparty_nip'])
    if (f) aq = aq.or(f)
  }
  const [{ data: kData, error: kErr }, { data: aData, error: aErr }, { data: onlyApp }] = await Promise.all([
    kq,
    aq,
    supabase.from('invoice_settings').select('only_this_app, only_this_app_since').eq('company_id', companyId!).maybeSingle(),
  ])
  if (kErr) return dbError(kErr.message)
  if (aErr) return dbError(aErr.message)
  const onlySince = onlyApp?.only_this_app ? ((onlyApp.only_this_app_since as string | null) ?? null) : null
  const ownKsef = new Set(own.map(r => r.ksef_number).filter(Boolean))
  const fromKsef = (kData ?? [])
    .filter(r => !r.ksef_number || !ownKsef.has(r.ksef_number))
    .map(r => ({
      id: r.id,
      kind: 'VAT',
      status: 'issued',
      number: r.invoice_number,
      issue_date: r.issue_date,
      sale_date: null,
      due_date: null,
      buyer_name: r.buyer_name,
      buyer_nip: r.buyer_nip,
      buyer_tax_id: r.buyer_identifier_value ?? null,
      currency: r.currency || 'UAH',
      net_total: Number(r.net_amount ?? 0),
      vat_total: Number(r.vat_amount ?? 0),
      gross_total: Number(r.gross_amount ?? 0),
      net_pln: Number(r.net_pln ?? r.net_amount ?? 0),
      vat_pln: Number(r.vat_pln ?? r.vat_amount ?? 0),
      gross_pln: Number(r.gross_pln ?? r.gross_amount ?? 0),
      payment_status: r.payment_status ?? 'unpaid',
      paid_amount: Number(r.paid_amount ?? 0),
      offset_amount: Number(r.offset_amount ?? 0),
      ksef_status: 'accepted',
      ksef_number: r.ksef_number,
      ksef_error: null,
      corrected_invoice_id: null,
      project_id: r.project_id ?? null,
      created_at: r.imported_at,
      source: 'ksef' as const,
      outside_app: !!onlySince && String(r.issue_date ?? '') >= onlySince,
    }))
  // Archiwum bez duplikatów: pomijamy faktury, które już są na liście (ten sam numer KSeF albo numer faktury)
  const listed = new Set([...own, ...fromKsef].flatMap(r => [r.ksef_number, r.number?.replace(/\s+/g, '').toUpperCase()]).filter(Boolean))
  const fromArchive = (aData ?? [])
    .filter(r => !(r.ksef_number && listed.has(r.ksef_number)) && !listed.has(String(r.number ?? '').replace(/\s+/g, '').toUpperCase()))
    .map(r => ({
      id: r.id,
      kind: r.invoice_type || 'VAT',
      status: 'issued',
      number: r.number,
      issue_date: r.issue_date,
      sale_date: r.sale_date ?? null,
      due_date: r.due_date ?? null,
      buyer_name: r.counterparty_name,
      buyer_nip: r.counterparty_nip,
      buyer_tax_id: null,
      currency: r.currency || 'UAH',
      net_total: Number(r.net_amount ?? 0),
      vat_total: Number(r.vat_amount ?? 0),
      gross_total: Number(r.gross_amount ?? 0),
      // Archiwum nie ma kursu: kwoty w walucie obcej zostają bez przeliczenia (lista je pomija w sumach)
      net_pln: (r.currency || 'UAH') === 'UAH' ? Number(r.net_amount ?? 0) : null,
      vat_pln: (r.currency || 'UAH') === 'UAH' ? Number(r.vat_amount ?? 0) : null,
      gross_pln: (r.currency || 'UAH') === 'UAH' ? Number(r.gross_amount ?? 0) : null,
      payment_status: (r.payment_status as string | null) ?? null,
      paid_amount: Number(r.paid_amount ?? 0),
      offset_amount: Number(r.offset_amount ?? 0),
      ksef_status: r.ksef_number ? 'accepted' : 'none',
      ksef_number: r.ksef_number ?? null,
      ksef_error: null,
      corrected_invoice_id: null,
      project_id: null,
      created_at: r.created_at,
      source: 'archive' as const,
    }))
  const all = [...own, ...fromKsef, ...fromArchive].sort((a, b) => {
    if (!a.number !== !b.number) return a.number ? 1 : -1 // szkice na górze
    const d = String(b.issue_date ?? '').localeCompare(String(a.issue_date ?? ''))
    if (d) return d
    return String(b.number ?? '').localeCompare(String(a.number ?? ''), 'pl', { numeric: true })
  })
  return NextResponse.json({ invoices: all })
}

/**
 * POST /api/invoicing/invoices — nowa faktura.
 * body: InvoiceInput + { issue: boolean } (issue=true: od razu wystaw i nadaj numer).
 */
export async function POST(request: NextRequest) {
  const raw = (await request.json().catch(() => ({}))) as InvoiceInput & { issue?: boolean; classification_confirm?: boolean; classification_request?: boolean }
  const g = await guardCompany(raw.company_id, 'invoices')
  if (g.error) return g.error
  // Rodzaj pozycji z cennika, kurs korekty z faktury pierwotnej, potwierdzenie klasyfikacji (sprzedaż zagraniczna)
  const prepared = await prepareInvoiceInput(raw, { userId: g.user.id, confirm: !!raw.classification_confirm })
  const body = Object.assign(prepared.input, { issue: raw.issue }) as InvoiceInput & { issue?: boolean }

  if (body.kind === 'ROZ') {
    const refs = await resolveAdvances(body.company_id, body.advance_invoice_ids)
    if ('error' in refs) return NextResponse.json({ error: refs.error }, { status: 400 })
    body.advance_refs = refs
  }
  const built = buildInvoice(body, !!body.issue)
  if ('errors' in built) return NextResponse.json({ error: built.errors[0], errors: built.errors }, { status: 400 })

  const supabase = createServiceRoleClient()
  if (built.row.corrected_invoice_id) {
    const { data: orig } = await supabase
      .from('sales_invoices')
      .select('id, company_id, number, issue_date, ksef_number, status')
      .eq('id', built.row.corrected_invoice_id as string)
      .maybeSingle()
    if (!orig || orig.company_id !== body.company_id) {
      return NextResponse.json({ error: 'Nie znaleziono faktury korygowanej' }, { status: 400 })
    }
    if (orig.status !== 'issued') return NextResponse.json({ error: 'Korygować można tylko wystawioną fakturę' }, { status: 400 })
    built.row.corrected_number = orig.number
    built.row.corrected_issue_date = orig.issue_date
    built.row.corrected_ksef_number = orig.ksef_number
  }

  const { data, error } = await supabase
    .from('sales_invoices')
    .insert({ ...built.row, ...(prepared.confirmPatch ?? {}), status: 'draft', created_by: g.user.id, created_via: 'app' })
    .select('id')
    .single()
  if (error) return dbError(error.message)
  const itemsErr = await saveItems(data.id, built.items)
  if (itemsErr) {
    await supabase.from('sales_invoices').delete().eq('id', data.id)
    return dbError(itemsErr)
  }
  try {
    await applyInvoiceProject(data.id, body.company_id, (body as { project_id?: unknown }).project_id)
  } catch (e) {
    return dbError((e as Error).message)
  }
  // Rachunek z oferty albo z jednej lub kilku видаткових накладних: powiązanie przy pierwszym zapisie
  await linkSourceDocs(body.company_id, data.id, sourceDocIds((body as { source_doc_ids?: unknown }).source_doc_ids)).catch(() => {})
  // Faktura z opłat Przechowalni opon: opłaty dostają powiązanie z fakturą (także szkicem; usunięcie szkicu je zwalnia)
  const tireCharges = (body as { tire_charge_ids?: unknown }).tire_charge_ids
  if (body.issue) {
    const r = await issueInvoice(data.id, g.user.id)
    if (tireCharges) await linkChargesToInvoice(body.company_id, data.id, tireCharges).catch(() => {})
    if ('error' in r) return NextResponse.json({ id: data.id, error: `Zapisano szkic, ale nie wystawiono: ${r.error}` }, { status: 409 })
    return NextResponse.json({ id: data.id, number: r.number })
  }
  if (tireCharges) await linkChargesToInvoice(body.company_id, data.id, tireCharges).catch(() => {})
  if (raw.classification_request) await requestClassificationConfirm(data.id, body, g.user.id).catch(() => {})
  return NextResponse.json({ id: data.id })
}

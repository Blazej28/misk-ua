import { NextRequest, NextResponse } from 'next/server'
import { applyInvoiceProject } from '@/lib/invoicing/projects'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { linkSourceDocs, sourceDocIds } from '@/lib/invoicing/offer-store'
import { claimCharges, logChargesInvoiced } from '@/lib/przechowalnia/server'
import { isInvoiceSource, sourceIds } from '@/lib/modules/invoice-source'
import { claimModuleRecords, MODULE_TAKEN } from '@/lib/modules/invoice-source-server'
import { ensureKsefExchangeRatesQuietly } from '@/lib/ksef/exchange-rates'
import { withAuthorNames } from '@/lib/invoicing/authorship'
import {
  buildInvoice,
  issueInvoice,
  resolveAdvances,
  saveItems,
  type InvoiceInput,
} from '@/lib/invoicing/invoice-service'
import { exemptSellerProblem } from '@/lib/invoicing/exempt-seller'
import { advanceStates, type AdvanceRow } from '@/lib/invoicing/advance-corrections'
import { prepareInvoiceInput, requestClassificationConfirm } from '@/lib/invoicing/classification-server'
import { invoiceSearchOr } from '@/lib/invoicing/search-filter'
import { withCorrectionLinks } from '@/lib/invoicing/correction-links'
import { isPeriodTaken, manualServiceLink } from '@/lib/invoicing/service-periods'
import { invoiceRequestHash, repeatedSave, savedByKey, similarInvoices } from '@/lib/invoicing/repeat-save'
import { isCorrectionKind } from '@/lib/invoicing/kinds'
import { isRequestRepeat, parseRequestKey } from '@/lib/http/request-key'
import { monthLabelLower } from '@/lib/months'
import { allRows, chunks, firstRows, listLimit } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const LIST_COLUMNS: string =
  'id, kind, status, number, issue_date, sale_date, due_date, buyer_name, buyer_nip, buyer_tax_id, currency, exchange_rate, net_total, vat_total, gross_total, net_pln, vat_pln, gross_pln, payment_status, paid_amount, corrections_total, offset_amount, ksef_status, ksef_number, ksef_error, corrected_invoice_id, corrected_ksef_number, project_id, created_at, created_by, issued_by, created_via, approval_status, approval_step, approval_path_id, last_emailed_at, oss_country, ksef_skipped_at, photo_kind:source_protocol->>kind'

/** GET /api/invoicing/invoices?company_id=…&q=…&status=…&ksef=…&from=…&to=… — faktury wystawione w aplikacji. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  // Lista pokazuje najnowsze i „Wczytaj starsze”; kafelki sum (niezapłacone) i zaliczki do rozliczenia liczą wszystkie
  const wantsAll = sp.get('payment') === 'unpaid' || sp.get('unsettled') === '1'
  const limit = wantsAll ? 200_000 : listLimit(sp.get('limit'), 1000)
  let q = supabase
    .from('sales_invoices')
    .select(LIST_COLUMNS + (sp.get('kind') ? ', vat_breakdown, order_total' : ''))
    .eq('company_id', companyId!)
    .order('issue_date', { ascending: false })
    .order('created_at', { ascending: false })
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
  const { data, error, more: moreOwn } = await firstRows<unknown>(q, limit)
  if (error) return dbError(error.message)
  type Row = {
    id: string
    number: string | null
    issue_date: string
    ksef_number: string | null
    created_by: string | null
    issued_by: string | null
  } & Record<string, unknown>
  // Waluta bez kursu: kolumny *_pln w bazie liczą kurs 1, więc szkic 100 EUR pokazywał „≈ 123,00 PLN” (UX-11)
  const noRate = (r: Record<string, unknown>) => (r.currency || 'UAH') !== 'UAH' && !Number(r.exchange_rate)
  let own = (await withAuthorNames((data ?? []) as unknown as Row[])).map(r => ({
    ...r,
    ...(noRate(r) ? { net_pln: null, vat_pln: null, gross_pln: null } : {}),
    source: 'app' as const,
  }))
  // Zaliczki jeszcze nierozliczone fakturą końcową (do wyboru w formularzu faktury końcowej)
  if (sp.get('unsettled') === '1') {
    const { data: finals, error: finalsErr } = await allRows(
      supabase
        .from('sales_invoices')
        .select('id, advance_invoices')
        .eq('company_id', companyId!)
        .eq('kind', 'ROZ')
        .neq('status', 'cancelled'),
    )
    // Bez pełnej listy rozliczona zaliczka wróciłaby do wyboru
    if (finalsErr) return dbError(finalsErr.message)
    const except = sp.get('except')
    const used = new Set(
      (finals ?? [])
        .filter(f => f.id !== except)
        .flatMap(f => ((f.advance_invoices ?? []) as { id: string }[]).map(a => a.id)),
    )
    // Kwota do odliczenia po korektach zaliczki; skorygowanej do zera nie ma czego rozliczać
    const open = own.filter(r => !used.has(r.id))
    try {
      const states = await advanceStates(open as unknown as AdvanceRow[])
      own = open
        .map(r => ({ ...r, gross_total: states.get(r.id)!.gross, vat_breakdown: states.get(r.id)!.breakdown }))
        .filter(r => r.gross_total >= 0.005)
    } catch (e) {
      return dbError((e as Error).message)
    }
  }
  if (sp.get('include_ksef') !== '1') return NextResponse.json({ invoices: own, more: moreOwn })

  // Faktury sprzedaży pobrane z KSeF (wystawione poza aplikacją). Pomijamy te, które
  // wystawiliśmy tutaj i wróciły z KSeF przy pobieraniu (ten sam numer KSeF).
  const wantsKsef =
    (!status || status === 'all' || status === 'issued') && (!ksef || ksef === 'all' || ksef === 'accepted')
  // Powiązania faktura ↔ korekta; „Niezapłacone” pomija faktury skorygowane do zera razem z ich korektami
  const linked = async (list: Parameters<typeof withCorrectionLinks>[2], more: boolean) => {
    const all = await withCorrectionLinks(supabase, companyId!, list)
    return NextResponse.json({ invoices: unpaid ? all.filter(r => !r.corrected_to_zero) : all, more })
  }
  if (!wantsKsef) return linked(own as unknown as Parameters<typeof linked>[0], moreOwn)
  await ensureKsefExchangeRatesQuietly(companyId)
  let kq = supabase
    .from('ksef_imported_invoices')
    .select(
      'id, ksef_number, invoice_number, issue_date, due_date, buyer_name, buyer_nip, buyer_identifier_value, net_amount, vat_amount, gross_amount, currency, net_pln, vat_pln, gross_pln, payment_status, paid_amount, corrections_total, offset_amount, project_id, imported_at, invoice_type',
    )
    .eq('company_id', companyId!)
    .eq('subject_type', 'Subject1')
    .neq('review_status', 'hidden')
    .order('issue_date', { ascending: false })
  if (unpaid) kq = kq.neq('payment_status', 'paid')
  if (from) kq = kq.gte('issue_date', from)
  if (to) kq = kq.lte('issue_date', to)
  if (text) {
    const f = invoiceSearchOr(
      text,
      ['invoice_number', 'buyer_name', 'ksef_number'],
      ['buyer_nip', 'buyer_identifier_value'],
    )
    if (f) kq = kq.or(f)
  }
  // Faktury przeniesione z poprzedniego programu (Archiwum): też na liście, z oznaczeniem „import”
  let aq = supabase
    .from('archived_invoices')
    .select(
      'id, invoice_type, number, issue_date, sale_date, due_date, counterparty_name, counterparty_nip, net_amount, vat_amount, gross_amount, currency, payment_status, paid_amount, offset_amount, ksef_number, created_at',
    )
    .eq('company_id', companyId!)
    .eq('kind', 'sale')
    .order('issue_date', { ascending: false })
  if (unpaid) aq = aq.in('payment_status', ['unpaid', 'partial'])
  if (from) aq = aq.gte('issue_date', from)
  if (to) aq = aq.lte('issue_date', to)
  if (text) {
    const f = invoiceSearchOr(text, ['number', 'counterparty_name', 'ksef_number'], ['counterparty_nip'])
    if (f) aq = aq.or(f)
  }
  const [
    { data: kData, error: kErr, more: moreKsef },
    { data: aData, error: aErr, more: moreArchive },
    { data: onlyApp },
  ] = await Promise.all([
    firstRows(kq, limit),
    firstRows(aq, limit),
    supabase
      .from('invoice_settings')
      .select('only_this_app, only_this_app_since')
      .eq('company_id', companyId!)
      .maybeSingle(),
  ])
  if (kErr) return dbError(kErr.message)
  if (aErr) return dbError(aErr.message)
  // Do pomijania duplikatów sprawdzamy własne faktury firmy niezależnie od filtrów listy.
  // Inaczej przy „Niezapłacone” zapłacona faktura z aplikacji znika, a jej kopia z KSeF
  // (bez statusu płatności) wraca na listę jako niezapłacona i zawyża „do zapłaty”.
  // Tylko faktury o numerach KSeF i numerach z list KSeF/Archiwum, porcjami: wcześniej wszystkie faktury firmy
  // z limitem 20 000, a Supabase oddaje najwyżej 1000 – przy większej firmie kopie wracały.
  const ksefNumbers = [...new Set((kData ?? []).map(r => r.ksef_number as string | null).filter(Boolean))] as string[]
  const archiveNumbers = [
    ...new Set(
      (aData ?? []).flatMap(r => {
        const n = String(r.number ?? '').trim()
        return n ? [n, n.replace(/\s+/g, '').toUpperCase()] : []
      }),
    ),
  ]
  const ownParts = await Promise.all([
    ...chunks(ksefNumbers).map(part => ownByColumn(supabase, companyId!, 'ksef_number', part)),
    ...chunks(archiveNumbers).map(part => ownByColumn(supabase, companyId!, 'number', part)),
  ])
  const oErr = ownParts.find(p => p.error)?.error
  if (oErr) return dbError(oErr.message)
  const ownAll = ownParts.flatMap(p => (p.data ?? []) as { number: string | null; ksef_number: string | null }[])
  const onlySince = onlyApp?.only_this_app ? ((onlyApp.only_this_app_since as string | null) ?? null) : null
  const ownKsef = new Set([...own, ...(ownAll ?? [])].map(r => r.ksef_number).filter(Boolean))
  const fromKsef = (kData ?? [])
    .filter(r => !r.ksef_number || !ownKsef.has(r.ksef_number))
    .map(r => ({
      id: r.id,
      kind: ksefListKind(r.invoice_type),
      status: 'issued',
      number: r.invoice_number,
      issue_date: r.issue_date,
      sale_date: null,
      // Termin z pliku faktury: bez niego zaległe faktury z KSeF nie były liczone jako „po terminie”
      due_date: r.due_date ?? null,
      buyer_name: r.buyer_name,
      buyer_nip: r.buyer_nip,
      buyer_tax_id: r.buyer_identifier_value ?? null,
      currency: r.currency || 'UAH',
      net_total: Number(r.net_amount ?? 0),
      vat_total: Number(r.vat_amount ?? 0),
      gross_total: Number(r.gross_amount ?? 0),
      // Faktura walutowa z KSeF bez przeliczenia: brak kwoty w PLN zamiast kwoty w walucie udającej złote (FIN-D10)
      ...((r.currency || 'UAH') !== 'UAH' && r.gross_pln == null
        ? { net_pln: null, vat_pln: null, gross_pln: null }
        : {
            net_pln: Number(r.net_pln ?? r.net_amount ?? 0),
            vat_pln: Number(r.vat_pln ?? r.vat_amount ?? 0),
            gross_pln: Number(r.gross_pln ?? r.gross_amount ?? 0),
          }),
      payment_status: r.payment_status ?? 'unpaid',
      paid_amount: Number(r.paid_amount ?? 0),
      corrections_total: Number(r.corrections_total ?? 0),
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
  const listed = new Set(
    [...own, ...(ownAll ?? []), ...fromKsef]
      .flatMap(r => [r.ksef_number, r.number?.replace(/\s+/g, '').toUpperCase()])
      .filter(Boolean),
  )
  const fromArchive = (aData ?? [])
    .filter(
      r =>
        !(r.ksef_number && listed.has(r.ksef_number)) &&
        !listed.has(
          String(r.number ?? '')
            .replace(/\s+/g, '')
            .toUpperCase(),
        ),
    )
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
  // Każde źródło oddało swoje najnowsze: wspólna lista jest pełna do `limit` pozycji, dalej mogłyby być luki
  return linked(
    all.slice(0, limit) as unknown as Parameters<typeof linked>[0],
    moreOwn || moreKsef || moreArchive || all.length > limit,
  )
}

/**
 * POST /api/invoicing/invoices — nowa faktura.
 * body: InvoiceInput + { issue: boolean } (issue=true: od razu wystaw i nadaj numer).
 * office_service { client_id, month } – faktura biura za obsługę klienta: zapisuje, który miesiąc rozlicza;
 * gdy ten miesiąc ma już fakturę, odpowiada 409 service_period_conflict, a office_service.confirm zapisuje mimo to.
 */
export async function POST(request: NextRequest) {
  const raw = (await request.json().catch(() => ({}))) as InvoiceInput & {
    issue?: boolean
    classification_confirm?: boolean
    classification_request?: boolean
    vat_confirm?: boolean
    office_service?: { client_id?: unknown; month?: unknown; confirm?: unknown }
    request_key?: unknown
    similar_confirm?: boolean
  }
  const g = await guardCompany(raw.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  // Ponowienie tej samej próby (zerwane połączenie, druga karta) oddaje fakturę zapisaną za pierwszym razem
  const key = parseRequestKey(raw.request_key)
  const hash = key ? invoiceRequestHash(raw) : null
  const repeated = async () => {
    const saved = key ? await savedByKey(raw.company_id, key) : null
    if (!saved || !key || !hash) return null
    if (raw.issue && saved.status === 'draft') {
      const vat = await exemptSellerProblem(raw.company_id, raw.kind, raw.items, raw.vat_confirm)
      if (vat) return NextResponse.json(vat, { status: 400 })
    }
    const r = await repeatedSave(raw.company_id, key, saved, { hash, issue: !!raw.issue, userId: g.user.id })
    return NextResponse.json(r.body, { status: r.status })
  }
  try {
    const again = await repeated()
    if (again) return again
  } catch (e) {
    return dbError((e as Error).message)
  }
  // Rodzaj pozycji z cennika, kurs korekty z faktury pierwotnej, potwierdzenie klasyfikacji (sprzedaż zagraniczna)
  const prepared = await prepareInvoiceInput(raw, { userId: g.user.id, confirm: !!raw.classification_confirm })
  if (prepared.error) return NextResponse.json({ error: prepared.error }, { status: 400 })
  const body = Object.assign(prepared.input, { issue: raw.issue }) as InvoiceInput & { issue?: boolean }

  if (body.kind === 'ROZ') {
    const refs = await resolveAdvances(body.company_id, body.advance_invoice_ids, { currency: body.currency })
    if ('error' in refs) return NextResponse.json({ error: refs.error }, { status: 409 })
    body.advance_refs = refs
  }
  if (body.issue) {
    const vat = await exemptSellerProblem(body.company_id, body.kind, body.items, raw.vat_confirm)
    if (vat) return NextResponse.json(vat, { status: 400 })
  }
  const built = buildInvoice(body, !!body.issue)
  if ('errors' in built) return NextResponse.json({ error: built.errors[0], errors: built.errors }, { status: 400 })

  const supabase = createServiceRoleClient()
  if (built.row.corrected_invoice_id) {
    const { data: orig } = await supabase
      .from('sales_invoices')
      .select('id, company_id, kind, number, issue_date, ksef_number, status')
      .eq('id', built.row.corrected_invoice_id as string)
      .maybeSingle()
    if (!orig || orig.company_id !== body.company_id) {
      return NextResponse.json({ error: 'Nie znaleziono faktury korygowanej' }, { status: 400 })
    }
    if (orig.status !== 'issued')
      return NextResponse.json({ error: 'Korygować można tylko wystawioną fakturę' }, { status: 400 })
    built.row.corrected_number = orig.number
    built.row.corrected_issue_date = orig.issue_date
    built.row.corrected_ksef_number = orig.ksef_number
  } else if (prepared.ksefOriginal) Object.assign(built.row, prepared.ksefOriginal)

  let service: Awaited<ReturnType<typeof manualServiceLink>> = null
  const periodConflict = (list: string) =>
    NextResponse.json(
      {
        error: `Za ${monthLabelLower(service!.row.service_months[0])} jest już faktura biura dla tego klienta (${list}).`,
        service_period_conflict: true,
      },
      { status: 409 },
    )
  if (raw.office_service && ['VAT', 'UPR'].includes(String(built.row.kind))) {
    try {
      service = await manualServiceLink(body.company_id, built.row.buyer_nip, raw.office_service)
    } catch (e) {
      return dbError((e as Error).message)
    }
    if (service?.existing.length && raw.office_service.confirm !== true) {
      return periodConflict(
        service.existing.map(i => (i.status === 'draft' ? 'szkic' : (i.number ?? 'bez numeru'))).join(', '),
      )
    }
  }

  if (key && body.issue && !raw.similar_confirm && !isCorrectionKind(built.row.kind as string)) {
    try {
      const list = await similarInvoices(built.row, key)
      if (list.length)
        return NextResponse.json(
          {
            error: `Dla tego nabywcy jest już faktura z tego dnia na tę samą kwotę (${list.join(', ')}).`,
            similar_invoice: true,
          },
          { status: 409 },
        )
    } catch (e) {
      return dbError((e as Error).message)
    }
  }

  const { data, error } = await supabase
    .from('sales_invoices')
    .insert({
      ...built.row,
      ...(service?.row ?? {}),
      ...(service && raw.office_service?.confirm === true ? { service_separate: true } : {}),
      ...(prepared.confirmPatch ?? {}),
      status: 'draft',
      created_by: g.user.id,
      created_via: 'app',
      request_key: key,
      request_hash: hash,
    })
    .select('id')
    .single()
  // Faktura cykliczna albo druga ręczna zapisana między sprawdzeniem a zapisem (blokada w bazie, migracja 494)
  if (service && isPeriodTaken(error)) return periodConflict('zapisana przed chwilą')
  if (isRequestRepeat(error)) {
    try {
      const again = await repeated()
      if (again) return again
    } catch (e) {
      return dbError((e as Error).message)
    }
  }
  if (error) return dbError(error.message)
  const itemsErr = await saveItems(data.id, built.items)
  if (itemsErr) {
    await supabase.from('sales_invoices').delete().eq('id', data.id)
    return dbError(itemsErr)
  }
  // Faktura z modułu branżowego (np. zlecenie serwisowe): powiązanie także przy szkicu, przed wystawieniem.
  // Bez powiązania nie ma faktury, bo klient dostałby drugą za to samo.
  const fromModule = (body as { module_source?: { source?: unknown; ids?: unknown } }).module_source
  const moduleIds = sourceIds(fromModule?.ids)
  // Tak samo faktura z oferty albo z jednej lub kilku WZ (numery WZ trafiają do XML) i z opłat Przechowalni opon
  // (usunięcie szkicu je zwalnia).
  const docIds = sourceDocIds((body as { source_doc_ids?: unknown }).source_doc_ids)
  const drop = () => supabase.from('sales_invoices').delete().eq('id', data.id)
  let charges: Awaited<ReturnType<typeof claimCharges>> = []
  try {
    const claimed =
      (!isInvoiceSource(fromModule?.source) ||
        !moduleIds.length ||
        (await claimModuleRecords(fromModule.source, body.company_id, data.id, moduleIds))) &&
      (await linkSourceDocs(body.company_id, data.id, docIds))
    charges = claimed
      ? await claimCharges(body.company_id, data.id, (body as { tire_charge_ids?: unknown }).tire_charge_ids)
      : null
    if (!charges) {
      await drop()
      return NextResponse.json({ error: MODULE_TAKEN }, { status: 409 })
    }
  } catch (e) {
    await drop()
    return dbError((e as Error).message)
  }
  try {
    await applyInvoiceProject(data.id, body.company_id, (body as { project_id?: unknown }).project_id)
  } catch (e) {
    return dbError((e as Error).message)
  }
  // Rachunek z oferty albo z jednej lub kilku видаткових накладних: powiązanie przy pierwszym zapisie
  await linkSourceDocs(
    body.company_id,
    data.id,
    sourceDocIds((body as { source_doc_ids?: unknown }).source_doc_ids),
  ).catch(() => {})
  // Faktura z opłat Przechowalni opon: opłaty dostają powiązanie z fakturą (także szkicem; usunięcie szkicu je zwalnia)
  const tireCharges = (body as { tire_charge_ids?: unknown }).tire_charge_ids
  if (body.issue) {
    const r = await issueInvoice(data.id, g.user.id)
    await logChargesInvoiced(body.company_id, data.id, charges).catch(() => {})
    if ('error' in r)
      return NextResponse.json(
        { id: data.id, error: `Zapisano szkic, ale nie wystawiono: ${r.error}` },
        { status: 409 },
      )
    return NextResponse.json({ id: data.id, number: r.number })
  }
  await logChargesInvoiced(body.company_id, data.id, charges).catch(() => {})
  if (raw.classification_request) await requestClassificationConfirm(data.id, body, g.user.id).catch(() => {})
  return NextResponse.json({ id: data.id })
}

/** Rodzaj faktury z listy KSeF („Vat”, „Kor”, „KorZal”, „Zal”…) na rodzaj w MiSK. */
function ksefListKind(type: string | null | undefined): string {
  const t = String(type ?? '').toUpperCase()
  if (t.startsWith('KOR')) return 'KOR'
  return ['ZAL', 'ROZ', 'UPR'].includes(t) ? t : 'VAT'
}

/** Własne faktury (bez szkiców) o podanych wartościach kolumny – do pomijania duplikatów z KSeF i Archiwum. */
function ownByColumn(
  supabase: ReturnType<typeof createServiceRoleClient>,
  companyId: string,
  column: 'ksef_number' | 'number',
  values: string[],
) {
  return allRows(
    supabase
      .from('sales_invoices')
      .select('number, ksef_number')
      .eq('company_id', companyId)
      .neq('status', 'draft')
      .in(column, values),
  )
}

import { APP_TIME_ZONE } from '@/lib/country'
import { get } from '@vercel/blob'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canAccessCompany } from '@/lib/auth/company-access'
import { incomeTaxRule } from '@/lib/closing/tax'
import { buildInvoice, issueInvoice, type InvoiceInput } from '@/lib/invoicing/invoice-service'
import { createPhotoSalesDraft, readSalesInvoicePhoto } from '@/lib/invoicing/invoice-photo'
import { basisFromText, exemptionBasisOf, photoWarnings, type PhotoInvoice } from '@/lib/invoicing/invoice-photo-core'
import { fileCorrectionMessage } from '@/lib/invoicing/sales-corrections-core'
import { applyInvoiceMatch, findInvoiceMatch } from './invoice-match'
import {
  deadlinePassed,
  deltaSummary,
  documentMonth,
  EMAIL_SOURCE_DOUBT,
  UPLOADER_CANNOT_INVOICE,
  lateDeltas,
  lateOptions,
  monthLabel,
  saleDoubts,
  vatDeadline,
  type LateKind,
  type SettledReason,
} from './late-period-core'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * Dokumenty ze zdjęć (WhatsApp, „Moje dokumenty”, e-mail): odczyt w tle zaraz po dodaniu.
 * - Odczyt pewny (pełne dane, zgodne kwoty, okres nierozliczony): od razu dokument – zakup w kosztach i VAT,
 *   sprzedaż wystawiona (bez wysyłki do KSeF), w miesiącu wg daty sprzedaży / wystawienia.
 * - Odczyt z wątpliwościami: szkic do sprawdzenia; do miesiąca trafia dopiero po „Sprawdzone, zatwierdź”.
 * - Zatwierdzenie za okres już rozliczony (zamknięty miesiąc, JPK, podatki wysłane, termin minął): alarm
 *   z wyliczeniem różnicy VAT / PIT / CIT i opisem opcji. Decyzję podejmuje księgowa.
 */

type Sb = ReturnType<typeof createServiceRoleClient>
const todayWarsaw = () => new Date().toLocaleDateString('sv-SE', { timeZone: APP_TIME_ZONE })
const fmtDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.')
/** Ponowna próba automatycznego szkicu sprzedaży po błędzie najwcześniej po tym czasie */
const RETRY_MS = 6 * 3600_000

// Okresy rozliczone

/** Dla każdego miesiąca (RRRR-MM): dlaczego jest już rozliczony. Pusta lista = okres otwarty. */
export async function settledPeriods(
  companyId: string,
  months: string[],
  sb: Sb = createServiceRoleClient(),
): Promise<Record<string, SettledReason[]>> {
  const uniq = [...new Set(months.filter(m => /^\d{4}-\d{2}$/.test(m)))]
  const out: Record<string, SettledReason[]> = Object.fromEntries(uniq.map(m => [m, []]))
  if (!uniq.length) return out
  const years = [...new Set(uniq.map(m => Number(m.slice(0, 4))))]
  const [closings, jpk, taxes, checklists] = await Promise.all([
    sb
      .from('month_closings')
      .select('month, closed_at')
      .eq('company_id', companyId)
      .eq('status', 'closed')
      .in('month', uniq),
    sb.from('jpk_files').select('year, month, created_at').eq('company_id', companyId).in('year', years),
    sb
      .from('tax_obligations')
      .select('month, tax_type, sent_at')
      .eq('company_id', companyId)
      .in('month', uniq)
      .not('sent_at', 'is', null),
    sb
      .from('monthly_checklists')
      .select('month, month_status')
      .eq('company_id', companyId)
      .in('month', uniq)
      .in('month_status', ['podatki_do_zaplaty', 'miesiac_zamkniety']),
  ])
  for (const c of closings.data ?? [])
    out[c.month]?.push({ code: 'closed', label: `Miesiąc zamknięty przez księgową ${fmtDate(String(c.closed_at))}` })
  for (const j of jpk.data ?? []) {
    const m = `${j.year}-${String(j.month).padStart(2, '0')}`
    if (out[m] && !out[m].some(r => r.code === 'jpk'))
      out[m].push({ code: 'jpk', label: `JPK_V7 za ten miesiąc przygotowany ${fmtDate(String(j.created_at))}` })
  }
  const sent: Record<string, string[]> = {}
  for (const t of taxes.data ?? []) (sent[t.month] ??= []).push(String(t.tax_type))
  for (const [m, types] of Object.entries(sent))
    out[m]?.push({
      code: 'tax_sent',
      label: `Podatki za ten miesiąc wysłane klientowi (${[...new Set(types)].join(', ')})`,
    })
  for (const c of checklists.data ?? []) {
    if (!out[c.month]?.some(r => r.code === 'tax_sent'))
      out[c.month]?.push({ code: 'checklist', label: 'Miesiąc rozliczony w panelu biura' })
  }
  const today = todayWarsaw()
  for (const m of uniq)
    if (deadlinePassed(m, today))
      out[m].push({ code: 'deadline', label: `Termin JPK_V7 i zaliczki minął (${fmtDate(vatDeadline(m))})` })
  return out
}

async function companyTax(sb: Sb, companyId: string) {
  const [{ data: company }, { data: settings }] = await Promise.all([
    sb.from('companies').select('tax_form, ryczalt_rate, vat_payer').eq('id', companyId).maybeSingle(),
    sb.from('invoice_settings').select('jpk_tax_basis').eq('company_id', companyId).maybeSingle(),
  ])
  const c = company as { tax_form?: string; ryczalt_rate?: number; vat_payer?: boolean } | null
  return {
    rule: incomeTaxRule(c?.tax_form, c?.ryczalt_rate),
    vatPayer: c?.vat_payer !== false,
    basis: ((settings as { jpk_tax_basis?: string } | null)?.jpk_tax_basis === 'issue' ? 'issue' : 'sale') as
      'sale' | 'issue',
  }
}

/** Miesiąc, do którego trafi dokument, i czy jest już rozliczony */
export async function periodOf(
  companyId: string,
  kind: LateKind,
  dates: { saleDate?: string | null; issueDate?: string | null },
  sb: Sb = createServiceRoleClient(),
): Promise<{ month: string | null; reasons: SettledReason[] }> {
  const { basis } = await companyTax(sb, companyId)
  const month = documentMonth(dates, kind === 'sale' ? basis : 'issue')
  if (!month) return { month: null, reasons: [] }
  return { month, reasons: (await settledPeriods(companyId, [month], sb))[month] ?? [] }
}

/** Alarm: zatwierdzony dokument za okres już rozliczony. Zwraca alarm albo null, gdy okres jest otwarty. */
export async function raiseLateAlert(opts: {
  companyId: string
  kind: LateKind
  documentId: string | null
  invoiceId: string
  label: string
  dates: { saleDate?: string | null; issueDate?: string | null }
  amounts: { net: number; vat: number; vatDeduction?: number }
  receivedAt: string | null
  userId: string | null
}) {
  const sb = createServiceRoleClient()
  const { rule, vatPayer, basis } = await companyTax(sb, opts.companyId)
  const month = documentMonth(opts.dates, opts.kind === 'sale' ? basis : 'issue')
  if (!month) return null
  const reasons = (await settledPeriods(opts.companyId, [month], sb))[month] ?? []
  if (!reasons.length) return null
  const deltas = lateDeltas(opts.kind, { ...opts.amounts, vatPayer }, rule)
  const receivedMonth = (opts.receivedAt ?? new Date().toISOString()).slice(0, 7)
  const options = lateOptions(opts.kind, {
    month,
    receivedMonth,
    deltas,
    deadlinePassed: reasons.some(r => r.code === 'deadline'),
  })
  const { data: alert, error } = await sb
    .from('late_document_alerts')
    .insert({
      company_id: opts.companyId,
      document_id: opts.documentId,
      kind: opts.kind,
      invoice_id: opts.invoiceId,
      doc_label: opts.label.slice(0, 300),
      month,
      reasons,
      vat_delta: deltas.vat,
      revenue_delta: deltas.revenue,
      cost_delta: deltas.cost,
      tax_delta: deltas.tax,
      tax_label: deltas.taxLabel,
      options,
      created_by: opts.userId,
    })
    .select('*')
    .single()
  if (error) {
    console.error('[photo-review] alarm:', error.message)
    return null
  }
  const { error: nErr } = await sb.from('client_notifications').insert({
    company_id: opts.companyId,
    title: `Dokument za rozliczony okres ${monthLabel(month)}: trzeba zdecydować`,
    body:
      `${opts.label}. ${deltaSummary(deltas)}.\n${reasons.map(r => `• ${r.label}`).join('\n')}\n` +
      `Opcje: ${options
        .filter(o => o.key !== 'none')
        .map(o => o.title)
        .join(' / ')}. Decyzja w Faktury (alarm nad listą).`,
    // typ z listy dozwolonych (client_notifications_type_check); rodzaj alarmu w metadata.kind
    type: 'system',
    status: 'unread',
    metadata: {
      kind: 'late_document',
      alert_id: alert.id,
      month,
      link: opts.kind === 'sale' ? '/invoices' : '/invoices?tab=purchases',
    },
  })
  if (nErr) console.error('[photo-review] powiadomienie:', nErr.message)
  return alert
}

// Zatwierdzanie

export type ApproveResult =
  | { ok: true; alert: { id: string; month: string } | null }
  | { ok: false; error: string; /** brak podstawy zwolnienia z VAT – lista pyta o nią */ needsExemptionBasis?: boolean }

/** Zakup ze zdjęcia: księgowanie (koszt + VAT) w miesiącu daty wystawienia */
export async function approvePurchase(
  invoiceId: string,
  userId: string | null,
  opts: { auto?: boolean } = {},
): Promise<ApproveResult> {
  const reviewer = opts.auto ? 'auto' : userId
  const sb = createServiceRoleClient()
  const { data: inv } = await sb
    .from('ksef_imported_invoices')
    .select(
      'id, company_id, document_id, invoice_number, seller_name, issue_date, net_amount, vat_amount, net_pln, vat_pln, currency, vat_deduction, kpir_category, photo_review_status, booking_type, acquisition_date',
    )
    .eq('id', invoiceId)
    .maybeSingle()
  if (!inv) return { ok: false, error: 'Nie znaleziono faktury' }
  if (inv.photo_review_status !== 'pending') return { ok: true, alert: null }
  const now = new Date().toISOString()
  const { data: done, error } = await sb
    .from('ksef_imported_invoices')
    .update({
      booking_type: 'cost',
      booking_date: inv.issue_date,
      kpir_category: inv.kpir_category ?? 'other_expenses',
      booked_at: now,
      booked_by: userId,
      status: 'processed',
      photo_review_status: 'approved',
      photo_reviewed_at: now,
      photo_reviewed_by: reviewer,
      updated_at: now,
    })
    .eq('id', invoiceId)
    .eq('photo_review_status', 'pending')
    .select('id')
  if (error) return { ok: false, error: safeErrorText(error.message) }
  if (!done?.length) return { ok: true, alert: null }
  if (inv.document_id)
    await sb.from('documents').update({ photo_reviewed_at: now, photo_reviewed_by: reviewer }).eq('id', inv.document_id)
  const pln = (inv.currency ?? 'UAH') === 'UAH'
  const alert = await raiseLateAlert({
    companyId: inv.company_id,
    kind: 'purchase',
    documentId: inv.document_id,
    invoiceId,
    label: `Zakup ${inv.invoice_number ?? 'bez numeru'} (${inv.seller_name ?? 'sprzedawca'})`,
    dates: { issueDate: inv.issue_date },
    amounts: {
      net: Number((pln ? inv.net_amount : (inv.net_pln ?? inv.net_amount)) ?? 0),
      vat: Number((pln ? inv.vat_amount : (inv.vat_pln ?? inv.vat_amount)) ?? 0),
      vatDeduction: inv.vat_deduction === '0' ? 0 : inv.vat_deduction === '50' ? 0.5 : 1,
    },
    receivedAt: inv.acquisition_date,
    userId,
  })
  return { ok: true, alert: alert ? { id: alert.id, month: alert.month } : null }
}

/** Sprzedaż ze zdjęcia: wystawienie szkicu z oryginalnym numerem (bez wysyłki do KSeF) */
export async function approveSale(
  invoiceId: string,
  userId: string | null,
  opts: { auto?: boolean; exemptionBasis?: string | null } = {},
): Promise<ApproveResult> {
  const reviewer = opts.auto ? 'auto' : userId
  const sb = createServiceRoleClient()
  const { data: inv } = await sb.from('sales_invoices').select('*').eq('id', invoiceId).maybeSingle()
  if (!inv) return { ok: false, error: 'Nie znaleziono szkicu' }
  if (inv.status !== 'draft') return { ok: true, alert: null }
  const { data: items } = await sb.from('sales_invoice_items').select('*').eq('invoice_id', invoiceId)
  // Stawka „zw” bez podstawy zwolnienia (starsze odczyty jej nie czytały): odczyt ze zdjęcia, a gdy go brak –
  // podstawa z ostatniej faktury firmy. Bez tego szkic „wisiał” z błędem przy każdym zatwierdzeniu.
  if ((items ?? []).some(i => i.vat_rate === 'zw') && !String(inv.exemption_basis ?? '').trim()) {
    const basis = exemptionBasisOf(opts.exemptionBasis) ?? (await exemptionBasisFor(inv))
    if (!basis)
      return {
        ok: false,
        needsExemptionBasis: true,
        error:
          'Brak podstawy zwolnienia z VAT (stawka „zw”). Otwórz szkic i wpisz ją w polu „Podstawa zwolnienia z VAT” (np. „art. 113 ust. 1 i 9 ustawy o VAT”) – wystarczy raz, kolejne faktury ze zdjęć tej firmy wezmą ją same.',
      }
    const type = /dyrektyw/i.test(basis) ? 'dyrektywa' : 'ustawa'
    const { error: upErr } = await sb
      .from('sales_invoices')
      .update({ exemption_basis: basis, exemption_type: type })
      .eq('id', invoiceId)
    if (upErr) return { ok: false, error: safeErrorText(upErr.message) }
    inv.exemption_basis = basis
    inv.exemption_type = type
  }
  const check = buildInvoice(
    {
      ...(inv as unknown as InvoiceInput),
      advance_refs: (inv.advance_invoices ?? []) as InvoiceInput['advance_refs'],
      items: (items ?? []) as InvoiceInput['items'],
    },
    true,
    // Faktura już wystawiona poza aplikacją (zdjęcie): przepisujemy, nie klasyfikujemy od nowa
    { skipClassification: true },
  )
  if ('errors' in check) return { ok: false, error: check.errors[0] }
  const r = await issueInvoice(invoiceId, userId)
  if ('error' in r) return { ok: false, error: r.error }
  const now = new Date().toISOString()
  const docId = (inv.source_protocol as { document_id?: string | null } | null)?.document_id ?? null
  if (docId) await sb.from('documents').update({ photo_reviewed_at: now, photo_reviewed_by: reviewer }).eq('id', docId)
  const rate = (inv.currency ?? 'UAH') === 'UAH' ? 1 : Number(inv.exchange_rate) || 1
  const alert = await raiseLateAlert({
    companyId: inv.company_id,
    kind: 'sale',
    documentId: docId,
    invoiceId,
    label: `Sprzedaż ${r.number} (${inv.buyer_name ?? 'nabywca'})`,
    dates: { saleDate: inv.sale_date, issueDate: inv.issue_date },
    amounts: { net: Number(inv.net_total ?? 0) * rate, vat: Number(inv.vat_total ?? 0) * rate },
    receivedAt: docId
      ? (((await sb.from('documents').select('created_at').eq('id', docId).maybeSingle()).data?.created_at as
          string | null) ?? null)
      : null,
    userId,
  })
  return { ok: true, alert: alert ? { id: alert.id, month: alert.month } : null }
}

/** Podstawa zwolnienia dla szkicu ze zdjęcia: z odczytu AI, a gdy jej brak – z ostatniej faktury firmy ze stawką „zw”. */
async function exemptionBasisFor(inv: {
  id: string
  company_id: string
  source_protocol?: unknown
}): Promise<string | null> {
  const sp = inv.source_protocol as {
    reading?: { exemptionBasis?: string | null; note?: string | null }
    warnings?: string[]
  } | null
  const read = sp?.reading?.exemptionBasis
  if (read?.trim()) return read.trim()
  // Starsze odczyty: podstawa bywa tylko w uwagach AI, np. „…ze zwolnieniem z VAT na podst. art. 113 ust. 1 i 9…”
  for (const t of [sp?.reading?.note, ...(sp?.warnings ?? [])]) {
    const b = basisFromText(t)
    if (b) return b
  }
  const { data } = await createServiceRoleClient()
    .from('sales_invoices')
    .select('exemption_basis')
    .eq('company_id', inv.company_id)
    .neq('id', inv.id)
    .not('exemption_basis', 'is', null)
    .neq('status', 'cancelled')
    .order('issue_date', { ascending: false })
    .limit(1)
  return (data?.[0]?.exemption_basis as string | null | undefined)?.trim() || null
}

/** „Sprawdzone, zatwierdź” dla wybranych dokumentów ze zdjęć (po id dokumentu) */
export async function approvePhotoDocuments(
  companyId: string,
  kind: 'sales' | 'cost',
  documentIds: string[],
  userId: string,
  opts: { exemptionBasis?: string | null } = {},
) {
  const sb = createServiceRoleClient()
  const { data: docs } = await sb
    .from('documents')
    .select('id, ksef_invoice_id, sales_invoice_id, ai_invoice_number')
    .eq('company_id', companyId)
    .in('id', documentIds.slice(0, 100))
  const results: {
    id: string
    ok: boolean
    error?: string
    alert?: { id: string; month: string } | null
    needsExemptionBasis?: boolean
  }[] = []
  for (const d of docs ?? []) {
    const invoiceId = kind === 'sales' ? d.sales_invoice_id : d.ksef_invoice_id
    if (!invoiceId) {
      results.push({ id: d.id, ok: false, error: 'Dokument nie jest jeszcze odczytany' })
      continue
    }
    const r =
      kind === 'sales'
        ? await approveSale(invoiceId, userId, { exemptionBasis: opts.exemptionBasis })
        : await approvePurchase(invoiceId, userId)
    results.push(
      r.ok
        ? { id: d.id, ok: true, alert: r.alert }
        : { id: d.id, ok: false, error: r.error, needsExemptionBasis: r.needsExemptionBasis },
    )
  }
  return results
}

// Automatyczny szkic sprzedaży

export type DraftSaleResult =
  | { ok: true; invoiceId: string; issued: boolean; doubts: string[] }
  | {
      ok: false
      error: string
      skipped?: boolean
      /** plik okazał się fakturą korygującą – zapisany jako korekta */ correction?: boolean
    }

/**
 * Zdjęcie faktury sprzedaży → szkic (oryginalny numer, pozycje, płatność). Pewny odczyt za otwarty okres
 * jest od razu wystawiany (bez KSeF). Bezpieczne przy wielokrotnym wywołaniu.
 */
export async function draftPhotoSale(
  documentId: string,
  opts: { force?: boolean; autoIssue?: boolean } = {},
): Promise<DraftSaleResult> {
  const sb = createServiceRoleClient()
  const { data: doc } = await sb
    .from('documents')
    .select(
      'id, company_id, document_type, file_path, file_url, mime_type, ai_invoice_number, ai_contractor_nip, amount, sales_invoice_id, ksef_invoice_id, duplicate_of, superseded_at, uploaded_by, photo_draft_at, source',
    )
    .eq('id', documentId)
    .maybeSingle()
  if (!doc) return { ok: false, error: 'Nie znaleziono dokumentu', skipped: true }
  if (doc.document_type !== 'sales_invoice') return { ok: false, error: 'To nie jest faktura sprzedaży', skipped: true }
  if (doc.sales_invoice_id || doc.ksef_invoice_id || doc.duplicate_of || doc.superseded_at)
    return { ok: false, error: 'Dokument jest już powiązany', skipped: true }
  const path =
    doc.file_path || (doc.file_url?.startsWith('/api/files/') ? doc.file_url.slice('/api/files/'.length) : null)
  if (!path) return { ok: false, error: 'Dokument bez pliku', skipped: true }

  const now = new Date().toISOString()
  const stale = new Date(Date.now() - (opts.force ? 3 * 60_000 : RETRY_MS)).toISOString()
  const { data: claimed, error: claimErr } = await sb
    .from('documents')
    .update({ photo_draft_at: now, photo_draft_error: null })
    .eq('id', doc.id)
    .is('sales_invoice_id', null)
    .or(`photo_draft_at.is.null,photo_draft_at.lt.${stale}`)
    .select('id')
  if (claimErr) return { ok: false, error: safeErrorText(claimErr.message), skipped: true }
  if (!claimed?.length) return { ok: false, error: 'Dokument jest właśnie odczytywany', skipped: true }
  const fail = async (error: string): Promise<DraftSaleResult> => {
    await sb
      .from('documents')
      .update({ photo_draft_error: error.slice(0, 300) })
      .eq('id', doc.id)
    return { ok: false, error }
  }

  // Ta sama faktura jest już w KSeF albo w aplikacji: tylko łączymy
  const match = await findInvoiceMatch(doc)
  if (match.sales || match.ksef) {
    await applyInvoiceMatch(doc, match)
    return match.sales
      ? { ok: true, invoiceId: match.sales.id, issued: true, doubts: [] }
      : { ok: false, error: 'Faktura jest już w KSeF', skipped: true }
  }

  let bytes: Uint8Array
  let mime = doc.mime_type || 'image/jpeg'
  try {
    const f = await get(path, { access: 'private' })
    if (!f || f.statusCode !== 200) return fail('Nie znaleziono pliku')
    mime = f.blob.contentType || mime
    bytes = new Uint8Array(await new Response(f.stream).arrayBuffer())
  } catch (e) {
    console.error('[photo-review] plik:', (e as Error).message)
    return fail('Nie udało się pobrać pliku')
  }
  const { data: company } = await sb.from('companies').select('name, nip').eq('id', doc.company_id).single()
  const reading = await readSalesInvoicePhoto({
    file: { bytes, mime },
    company: { name: company?.name ?? '', nip: company?.nip ?? null },
    companyId: doc.company_id,
    userId: (doc.uploaded_by as string | null) ?? null,
  })
  if ('error' in reading) return fail(reading.error)
  if (!reading.number && doc.ai_invoice_number) reading.number = doc.ai_invoice_number
  // Faktura korygująca z innego programu: nie robimy z niej zwykłej faktury – zapis jako korekta i połączenie z pierwotną
  if (reading.isCorrection)
    return (await uploaderMayInvoice(doc)) ? saveCorrectionFromFile(doc, reading) : fail(CORRECTION_DENIED)
  // Ta faktura już jest w KSeF albo w imporcie z innego programu (odczyt pliku jest dokładniejszy niż wstępne dane
  // dokumentu): szkic nie powstaje – byłby dublem z innym statusem na liście Faktur
  const { existingSaleFor } = await import('@/lib/invoicing/photo-sales-reconcile')
  const existing = await existingSaleFor(String(doc.company_id), {
    number: reading.number,
    buyerNip: reading.buyerNip,
    gross: reading.grossTotal,
  })
  if (existing) {
    const at = new Date().toISOString()
    await sb
      .from('documents')
      .update({
        ...(existing.ksefRowId ? { ksef_invoice_id: existing.ksefRowId } : {}),
        superseded_at: at,
        photo_reviewed_at: at,
        photo_reviewed_by: 'auto',
        photo_doubts: [],
        photo_draft_error: null,
      })
      .eq('id', doc.id)
    return {
      ok: false,
      error: existing.ksefRowId ? 'Faktura jest już w KSeF' : 'Faktura jest już w imporcie z innego programu',
      skipped: true,
    }
  }
  const userId = (doc.uploaded_by as string | null) ?? 'auto'
  const draft = await createPhotoSalesDraft({
    companyId: doc.company_id,
    userId,
    reading,
    documentId: doc.id,
    via: 'app',
    file: { bytes, mime, name: `faktura-${reading.number ?? 'zdjecie'}` },
  })
  if ('error' in draft) return fail(draft.error)

  const today = todayWarsaw()
  const doubts = saleDoubts(reading, photoWarnings(reading, draft.line.gross), {
    today,
    isPdf: mime === 'application/pdf',
  })
  // Numer zajęty przez inną fakturę w aplikacji = kolizja
  if (reading.number) {
    const { data: same } = await sb
      .from('sales_invoices')
      .select('id')
      .eq('company_id', doc.company_id)
      .eq('number', reading.number)
      .neq('id', draft.invoiceId)
      .neq('status', 'draft')
      .limit(1)
    if (same?.length) doubts.push(`Numer ${reading.number} jest już na innej fakturze`)
  }
  const period = await periodOf(
    doc.company_id,
    'sale',
    { saleDate: reading.saleDate ?? reading.issueDate, issueDate: reading.issueDate },
    sb,
  )
  if (period.reasons.length)
    doubts.push(
      `Okres ${period.month ? monthLabel(period.month) : ''} jest już rozliczony – zatwierdzenie podniesie alarm`,
    )

  // Plik z maila na adres firmy (nadawca niepotwierdzony) nie wystawia faktury sam: zostaje szkicem (S-02)
  if (doc.source === 'email') doubts.push(EMAIL_SOURCE_DOUBT)
  // Pracownik i inna osoba bez „Wystawiania faktur” nie wystawia faktury samym wgraniem pliku (audyt P5-03)
  if (!(await uploaderMayInvoice(doc))) doubts.push(UPLOADER_CANNOT_INVOICE)
  await sb.from('documents').update({ photo_doubts: doubts }).eq('id', doc.id)

  let issued = false
  if (!doubts.length && opts.autoIssue !== false) {
    const r = await approveSale(draft.invoiceId, doc.uploaded_by as string | null, { auto: true })
    issued = r.ok
    if (!r.ok)
      await sb
        .from('documents')
        .update({ photo_doubts: [r.error] })
        .eq('id', doc.id)
  }
  // Wgrany plik faktury sprzedaży: kontrola ciągłości numeracji (luki, duplikaty) z powiadomieniem
  const { runNumberingCheckQuietly } = await import('@/lib/invoicing/numbering-check-server')
  await runNumberingCheckQuietly({
    companyId: String(doc.company_id),
    trigger: 'file',
    actorId: (doc.uploaded_by as string | null) ?? null,
  })
  return { ok: true, invoiceId: draft.invoiceId, issued, doubts }
}

const CORRECTION_DENIED =
  'To faktura korygująca. Zapisuje ją osoba z uprawnieniem do wystawiania faktur: niech doda ten plik ze swojego konta.'

/** Czy osoba, która wgrała plik, może wystawiać faktury w tej firmie (plik bez autora: decydują inne kontrole). */
export async function uploaderMayInvoice(doc: { company_id: string; uploaded_by: string | null }): Promise<boolean> {
  if (!doc.uploaded_by) return true
  const { data: u } = await createServiceRoleClient()
    .from('users')
    .select('id, role')
    .eq('id', doc.uploaded_by)
    .maybeSingle()
  if (!u) return false
  return canAccessCompany(u as { id: string; role: string | null }, doc.company_id, {
    permission: 'invoices',
    write: true,
  })
}

async function saveCorrectionFromFile(
  doc: { id: string; company_id: string; uploaded_by: string | null; ai_invoice_number: string | null },
  reading: PhotoInvoice,
): Promise<DraftSaleResult> {
  const sb = createServiceRoleClient()
  const { saveFileCorrection } = await import('@/lib/invoicing/sales-corrections')
  const r = await saveFileCorrection({
    companyId: String(doc.company_id),
    userId: doc.uploaded_by,
    reading,
    fileName: reading.number ? `korekta-${reading.number}` : null,
    documentId: doc.id,
  })
  if ('error' in r) {
    await sb
      .from('documents')
      .update({ photo_draft_error: r.error.slice(0, 300) })
      .eq('id', doc.id)
    return { ok: false, error: r.error }
  }
  const message = fileCorrectionMessage({
    number: reading.number,
    correctedNumber: reading.correctedNumber,
    originalNumber: r.original?.number ?? null,
    reduced: r.reduced,
  })
  // Dokument obsłużony: nie wraca do kolejki szkiców (photo_reviewed_at)
  await sb
    .from('documents')
    .update({
      photo_reviewed_at: new Date().toISOString(),
      photo_reviewed_by: 'auto',
      photo_doubts: [],
      photo_draft_error: null,
    })
    .eq('id', doc.id)
  return { ok: false, skipped: true, error: message, correction: true }
}

/** Zaległe zdjęcia faktur sprzedaży bez szkicu – w tle (otwarcie listy, cron) */
export async function draftPendingPhotoSales(opts: { companyId?: string; deadline?: number; max?: number } = {}) {
  const sb = createServiceRoleClient()
  const deadline = opts.deadline ?? Date.now() + 90_000
  let q = sb
    .from('documents')
    .select('id')
    .eq('document_type', 'sales_invoice')
    .is('sales_invoice_id', null)
    .is('ksef_invoice_id', null)
    .is('duplicate_of', null)
    .is('superseded_at', null)
    .is('photo_reviewed_at', null)
    .not('file_url', 'is', null)
    .gte('created_at', new Date(Date.now() - 180 * 86_400_000).toISOString())
    .or(`photo_draft_at.is.null,photo_draft_at.lt.${new Date(Date.now() - RETRY_MS).toISOString()}`)
    .order('created_at', { ascending: false })
    .limit(opts.max ?? 10)
  if (opts.companyId) q = q.eq('company_id', opts.companyId)
  const { data, error } = await q
  if (error) {
    console.error('[photo-review] zaległe:', error.message)
    return { checked: 0, drafted: 0, issued: 0 }
  }
  let drafted = 0
  let issued = 0
  for (const d of data ?? []) {
    if (Date.now() > deadline) break
    const r = await draftPhotoSale(d.id as string).catch(
      e => ({ ok: false, error: (e as Error).message }) as DraftSaleResult,
    )
    if (r.ok) {
      drafted++
      if (r.issued) issued++
    }
  }
  return { checked: (data ?? []).length, drafted, issued }
}

// Decyzja księgowej

const DECISION_LABEL = {
  correction: 'Korekta JPK_V7 za ten okres',
  current_period: 'Ujęcie w bieżącym okresie',
  declaration: 'Korekta zaliczki / deklaracji',
  none: 'Inna decyzja / bez zmian',
} as const

export async function decideLateAlert(o: {
  companyId: string
  id: string
  decision: keyof typeof DECISION_LABEL
  note: string | null
  userId: string
}) {
  const sb = createServiceRoleClient()
  const { data: a } = await sb
    .from('late_document_alerts')
    .select('*')
    .eq('id', o.id)
    .eq('company_id', o.companyId)
    .maybeSingle()
  if (!a) return { error: 'Nie znaleziono alarmu' }
  if (o.decision === 'current_period') {
    if (a.kind !== 'purchase' || !a.invoice_id)
      return { error: 'Sprzedaży nie można przenieść do bieżącego okresu – wykazuje się ją w miesiącu sprzedaży' }
    const { error } = await sb
      .from('ksef_imported_invoices')
      .update({ booking_date: todayWarsaw(), updated_at: new Date().toISOString() })
      .eq('id', a.invoice_id)
      .eq('company_id', o.companyId)
    if (error) return { error: safeErrorText(error.message) }
  }
  const now = new Date().toISOString()
  const { data, error } = await sb
    .from('late_document_alerts')
    .update({ status: 'resolved', decision: o.decision, decision_note: o.note, decided_by: o.userId, decided_at: now })
    .eq('id', o.id)
    .select('*')
    .single()
  if (error) return { error: safeErrorText(error.message) }
  await sb
    .from('client_notifications')
    .update({ status: 'resolved' })
    .eq('company_id', o.companyId)
    .eq('type', 'system')
    .contains('metadata', { alert_id: o.id })
  return { alert: data, label: DECISION_LABEL[o.decision] }
}

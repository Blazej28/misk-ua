import { TAX_ID_T, hasTaxIdLength } from '@/lib/country/ua/ids'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { assertAiBudget } from '@/lib/ai/budget'
import { get } from '@vercel/blob'
import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { startPendingPurchaseApprovalsQuietly } from '@/lib/approvals/server'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { receiptNeedsKsefInvoice } from './late-period-core'
import { sameInvoice } from './invoice-match-core'
import type { SpotMethod } from '@/lib/invoicing/paid-on-spot-core'
import { effectivePermissions } from '@/lib/team'
import { contentMime, xmlInvoiceText } from '@/lib/files/mime'
import {
  PurchaseAi,
  bookingFor,
  purchaseBuyer,
  buildPurchaseXml,
  isoDate,
  photoKsefNumber,
  purchasePrompt,
  readingFromEdit,
  toPurchaseReading,
  rateValue,
  totalsOf,
  type EditLineInput,
  type PurchaseLine,
  type PurchaseReading,
} from './photo-purchase-core'
import { round2 } from '@/lib/utils'
import { safeErrorText } from '@/lib/security/safe-error'
import { AI_MODELS } from '@/lib/ai/models'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

export * from './photo-purchase-core'

/**
 * Faktury i paragony zakupowe ze zdjęć (WhatsApp, „Moje dokumenty”) opisywane tak samo jak faktury z KSeF.
 *
 * Po dodaniu zdjęcia AI czyta pozycje, kwoty i sposób zapłaty, proponuje opis, kategorię kosztu i projekt.
 * Powstaje faktura zakupowa w ksef_imported_invoices (origin = 'photo') z XML w strukturze FA, więc działa
 * cały opis z Zakupów: kategoria, zakres, sklep, auto, projekt (także na pozycje), materiały i magazyn.
 * Gotówka / karta / BLIK: oznaczamy zapłatę; kartę szukamy na wyciągu, a gdy jej nie ma — „do zwrotu”.
 * Dokument ze zdjęciem zostaje w „Moje dokumenty” powiązany z fakturą (nie liczy się drugi raz).
 * Gdy ta sama faktura przyjdzie później z KSeF, faktura ze zdjęcia dostaje numer i XML z KSeF, a opis zostaje.
 */

const MODELS = [process.env.PROTOCOL_AI_MODEL, AI_MODELS.smart, process.env.DOCUMENT_AI_MODEL, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)
export const PURCHASE_DOC_TYPES = ['cost_invoice', 'receipt'] as const
/** PDF, zdjęcia i e-faktury XML (UBL / Peppol, XRechnung, ZUGFeRD, FatturaPA) – także z zagranicznych portali */
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/xml']
/** Ponowna próba odczytu po błędzie (np. chwilowy problem z AI) najwcześniej po tym czasie */
const RETRY_MS = 6 * 3600_000

export type PromoteResult =
  | {
      ok: true
      invoiceId: string
      reading: PurchaseReading
      payment: SpotMethod | null
      refund: string | null
      toDescribe: boolean
      /** odczyt pewny: od razu zaksięgowany */ approved?: boolean
    }
  | { ok: false; error: string; skipped?: boolean }

export async function documentFileBytes(doc: {
  file_path: string | null
  file_url: string | null
}): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const path =
    doc.file_path || (doc.file_url?.startsWith('/api/files/') ? doc.file_url.slice('/api/files/'.length) : null)
  if (path) {
    const f = await get(path, { access: 'private' }).catch(() => null)
    if (f && f.statusCode === 200 && f.stream)
      return { bytes: new Uint8Array(await new Response(f.stream).arrayBuffer()), mime: f.blob.contentType || '' }
  }
  if (doc.file_url?.startsWith('https://')) {
    const r = await fetch(doc.file_url, { signal: AbortSignal.timeout(30_000) }).catch(() => null)
    if (r?.ok) return { bytes: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get('content-type') || '' }
  }
  return null
}

async function readPurchase(opts: {
  file: { bytes: Uint8Array; mime: string }
  company: { name: string; nip: string | null }
  companyId: string
  userId?: string | null
  categories: string[]
  projects: { name: string; hint: string | null }[]
  hint: string | null
}): Promise<PurchaseReading | { error: string }> {
  const { bytes, mime } = opts.file
  if (mime === 'image/heic')
    return { error: 'Zdjęcie w formacie HEIC (iPhone) – zapisz je jako JPG albo zrób zrzut ekranu i dodaj ponownie' }
  if (!FILE_TYPES.includes(mime)) return { error: 'Odczyt pozycji działa dla PDF, zdjęć (JPG, PNG) i e-faktur XML' }
  if (bytes.length > 20 * 1024 * 1024) return { error: 'Plik jest za duży (limit 20 MB)' }
  const prompt = purchasePrompt({
    company: opts.company,
    categories: opts.categories,
    projects: opts.projects,
    hint: opts.hint,
  })
  for (const model of MODELS) {
    try {
      await assertAiBudget(opts.companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(60_000),
        maxOutputTokens: 4_000,
        messages: [
          {
            role: 'user',
            content: [
              mime === 'application/xml'
                ? {
                    type: 'text',
                    text: `E-faktura w formacie XML (np. UBL / Peppol, XRechnung, ZUGFeRD, FatturaPA):\n\n${xmlInvoiceText(bytes)}`,
                  }
                : mime === 'application/pdf'
                  ? { type: 'file', data: bytes, mediaType: 'application/pdf' }
                  : { type: 'image', image: bytes, mediaType: mime },
              { type: 'text', text: prompt },
            ],
          },
        ],
      })
      await recordAiTokens({
        companyId: opts.companyId,
        userId: opts.userId,
        source: 'invoices',
        model: String(model),
        usage,
      })
      const m = text.match(/\{[\s\S]*\}/)
      if (!m) continue
      const r = PurchaseAi.safeParse(JSON.parse(m[0]))
      if (r.success)
        return toPurchaseReading(r.data, {
          ourNip: opts.company.nip,
          categories: opts.categories,
          projects: opts.projects.map(p => p.name),
        })
    } catch (e) {
      console.error('[photo-purchase]', model, e instanceof Error ? e.message : e)
    }
  }
  return { error: 'Nie udało się odczytać dokumentu' }
}

/** Powiadomienie w aplikacji firmy: dokumentu zakupu nie udało się odczytać – trzeba go sprawdzić. */
async function notifyReadFailed(
  supabase: ReturnType<typeof createServiceRoleClient>,
  doc: { id: string; company_id: string; file_name?: string | null; ai_invoice_number?: string | null },
  error: string,
) {
  const name = doc.ai_invoice_number || doc.file_name || 'dokument'
  const { error: e } = await supabase.from('client_notifications').insert({
    company_id: doc.company_id,
    title: 'Не вдалося прочитати документ закупівлі',
    body: `${name}: ${error}. Перевірте його в Рахунки → Закупівлі (розділ «Рахунки та чеки з фото») і натисніть «Прочитати ще раз» або введіть дані вручну.`,
    type: 'system',
    status: 'unread',
    metadata: { kind: 'purchase_read_failed', document_id: doc.id, link: '/invoices?tab=purchases' },
  })
  if (e) console.error('[photo-purchase] powiadomienie:', e.message)
}

const DOC_COLS =
  'id, company_id, document_type, file_path, file_url, mime_type, description, file_name, project_id, amount, currency, doc_date, ai_invoice_number, ai_contractor_nip, ai_contractor_name, payment_method, bank_transaction_id, ksef_invoice_id, duplicate_of, sales_invoice_id, related_invoice_id, purchase_ai_at, uploaded_by, source'

/**
 * Zdjęcie faktury kosztowej / paragonu → faktura zakupowa z opisem (AI). Bezpieczne przy wielokrotnym
 * wywołaniu: dokument już powiązany z fakturą albo właśnie czytany jest pomijany.
 */
export async function promotePhotoPurchase(
  documentId: string,
  opts: {
    force?: boolean
    /** „To jednak nasz zakup – dodaj mimo to”: pomija ocenę AI, że to nie zakup firmy */ acceptNotPurchase?: boolean
  } = {},
): Promise<PromoteResult> {
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase.from('documents').select(DOC_COLS).eq('id', documentId).maybeSingle()
  if (!doc) return { ok: false, error: 'Nie znaleziono dokumentu', skipped: true }
  if (!(PURCHASE_DOC_TYPES as readonly string[]).includes(doc.document_type))
    return { ok: false, error: 'To nie jest dokument zakupu', skipped: true }
  if (doc.ksef_invoice_id || doc.duplicate_of || doc.sales_invoice_id || doc.related_invoice_id)
    return { ok: false, error: 'Dokument jest już powiązany z fakturą', skipped: true }
  if (!doc.file_path && !doc.file_url) return { ok: false, error: 'Dokument bez pliku', skipped: true }

  // Rezerwacja: tylko jeden odczyt naraz (wysyłka, otwarcie Zakupów, cron)
  const now = new Date().toISOString()
  const staleBefore = new Date(Date.now() - (opts.force ? 3 * 60_000 : RETRY_MS)).toISOString()
  const { data: claimed } = await supabase
    .from('documents')
    .update({ purchase_ai_at: now, purchase_ai_error: null })
    .eq('id', doc.id)
    .is('ksef_invoice_id', null)
    .or(`purchase_ai_at.is.null,purchase_ai_at.lt.${staleBefore}`)
    .select('id')
  if (!claimed?.length) return { ok: false, error: 'Dokument jest właśnie odczytywany', skipped: true }

  const fail = async (error: string): Promise<PromoteResult> => {
    await supabase
      .from('documents')
      .update({ purchase_ai_error: error.slice(0, 300) })
      .eq('id', doc.id)
    // Alert w dzwonku przy pierwszym, automatycznym odczycie (ręczne „Odczytaj ponownie” pokazuje błąd od razu)
    if (!opts.force && !doc.purchase_ai_at) await notifyReadFailed(supabase, doc, error)
    return { ok: false, error }
  }

  const [{ data: company }, { data: cats }, { data: projs }] = await Promise.all([
    supabase.from('companies').select('name, nip').eq('id', doc.company_id).maybeSingle(),
    supabase
      .from('invoice_categories')
      .select('id, name')
      .eq('company_id', doc.company_id)
      .is('archived_at', null)
      .limit(200),
    supabase
      .from('projects')
      .select('id, name, buyer_name, status')
      .eq('company_id', doc.company_id)
      .eq('status', 'active')
      .limit(150),
  ])
  const file = await documentFileBytes(doc)
  if (!file) return fail('Nie udało się pobrać pliku dokumentu')
  // Typ z zawartości pliku: faktury z portali i maili mają często ogólny albo błędny typ
  const mime = contentMime(FILE_TYPES.includes(doc.mime_type ?? '') ? doc.mime_type : file.mime, file.bytes, FILE_TYPES)
  const reading = await readPurchase({
    file: { bytes: file.bytes, mime },
    company: { name: company?.name ?? '', nip: company?.nip ?? null },
    companyId: doc.company_id,
    userId: (doc.uploaded_by as string | null) ?? null,
    categories: (cats ?? []).map(c => c.name as string),
    projects: (projs ?? []).map(p => ({ name: p.name as string, hint: (p.buyer_name as string | null) ?? null })),
    hint: [doc.description, doc.file_name].filter(Boolean).join(' · ') || null,
  })
  if ('error' in reading) return fail(reading.error)
  if (!reading.isPurchase && !opts.acceptNotPurchase)
    return fail('AI uznało, że to nie jest zakup firmy – sprawdź rodzaj dokumentu')
  if (!reading.lines.length || reading.gross <= 0) return fail('Nie odczytano kwot dokumentu')

  // Braki z odczytu uzupełniamy tym, co już wiadomo o dokumencie
  if (!reading.number && doc.ai_invoice_number) reading.number = doc.ai_invoice_number
  if (!reading.sellerNip && !reading.foreign && doc.ai_contractor_nip)
    reading.sellerNip = String(doc.ai_contractor_nip).replace(/\D/g, '') || null
  if (!reading.sellerName && doc.ai_contractor_name) reading.sellerName = doc.ai_contractor_name
  if (!reading.issueDate) reading.issueDate = isoDate(doc.doc_date) ?? todayInCountry()

  const categoryId = reading.category
    ? (((cats ?? []).find(c => c.name === reading.category)?.id as string | undefined) ?? null)
    : null
  // Projekt wybrany przy dodawaniu dokumentu ma pierwszeństwo przed propozycją AI
  const aiProject = reading.project
    ? (((projs ?? []).find(p => p.name === reading.project)?.id as string | undefined) ?? null)
    : null
  const proposedProject = (doc.project_id as string | null) ?? aiProject
  // Od pracownika (WhatsApp albo bez uprawnienia „Faktury”) i z maila przekazanego na adres firmy (nadawcy nie da się
  // potwierdzić) faktura czeka na opis fakturzystki: projekt jest tylko podpowiedzią, do projektu trafia dopiero po sprawdzeniu
  // (wyjątek: osoba z uprawnieniem „Faktury” sama podała projekt w podpisie zdjęcia na WhatsAppie – wtedy project_id
  // jest na dokumencie i trafia od razu do projektu, jak przy dodaniu w aplikacji)
  const trusted =
    (doc.source !== 'whatsapp' || !!doc.project_id) &&
    doc.source !== 'email' &&
    (await canDescribePurchases(doc.uploaded_by as string | null, doc.company_id))
  const projectId = trusted ? proposedProject : null
  const buyer = purchaseBuyer(reading, { name: company?.name ?? null, nip: company?.nip ?? null })
  const xml = buildPurchaseXml(reading, { name: buyer.name ?? '', nip: buyer.nip })
  const booking = bookingFor(reading.kind, receiptNeedsKsefInvoice(reading))
  const issue = reading.issueDate!
  const row = {
    company_id: doc.company_id,
    ksef_number: photoKsefNumber(doc.id),
    invoice_number: reading.number ?? `Чек ${issue}`,
    issue_date: issue,
    acquisition_date: now,
    seller_nip: reading.sellerNip,
    seller_name: reading.sellerName ?? 'Продавець (чек)',
    // Nabywca z dokumentu: faktura na osobę prywatną nie może wyglądać jak wystawiona na firmę
    buyer_nip: buyer.nip,
    buyer_name: buyer.name,
    net_amount: reading.net,
    vat_amount: reading.vat,
    gross_amount: reading.gross,
    currency: reading.currency,
    subject_type: 'Subject2',
    status: 'imported',
    source: 'manual',
    origin: 'photo',
    document_id: doc.id,
    xml_content: xml,
    xml_downloaded_at: now,
    invoice_type: reading.kind === 'invoice' ? 'VAT' : 'UPR',
    form_code: 'FA',
    due_date: reading.paid ? null : reading.dueDate,
    // Odczyt ze zdjęcia to propozycja: koszt w KPiR i VAT (miesiąc wg daty wystawienia) dopiero po zatwierdzeniu
    // przez dodającego („Sprawdzone, zatwierdź” w Faktury → Zakupy). Kategoria KPiR i odliczenie VAT są już przygotowane.
    booking_type: 'none',
    booking_date: null,
    photo_review_status: 'pending',
    kpir_category: booking.kpir_category,
    vat_deduction: booking.vat_deduction,
    category_id: categoryId,
    category_ai: !!categoryId,
    category_ai_checked_at: now,
    project_id: projectId,
    project_ai: !!projectId && !doc.project_id,
    description_status: trusted ? null : 'to_describe',
    suggested_project_id: trusted ? null : proposedProject,
    submitted_by: (doc.uploaded_by as string | null) ?? null,
    ai_description:
      [
        reading.summary,
        reading.note ? `Примітка розпізнавання: ${reading.note}` : null,
        aiProject && !doc.project_id && reading.projectReason ? `Проєкт: ${reading.projectReason}` : null,
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 2000) || null,
    notes: reading.summary,
  }
  const { data: inv, error } = await supabase.from('ksef_imported_invoices').insert(row).select('id').single()
  if (error || !inv) {
    // Ten sam dokument zapisany równolegle – bierzemy istniejącą fakturę
    const { data: existing } = await supabase
      .from('ksef_imported_invoices')
      .select('id')
      .eq('company_id', doc.company_id)
      .eq('ksef_number', row.ksef_number)
      .maybeSingle()
    if (!existing) return fail(`Nie udało się zapisać faktury: ${error?.message ?? 'błąd'}`)
    await supabase.from('documents').update({ ksef_invoice_id: existing.id }).eq('id', doc.id)
    return { ok: false, error: 'Faktura już istnieje', skipped: true }
  }

  // Wydatek z wyciągu powiązany dotąd z samym zdjęciem przechodzi na fakturę (zapłata liczona raz)
  if (doc.bank_transaction_id) {
    await supabase.from('documents').update({ bank_transaction_id: null }).eq('id', doc.id)
    const { syncTxCoverage } = await import('./payment')
    await syncTxCoverage(doc.bank_transaction_id).catch(() => undefined)
  }
  await supabase
    .from('documents')
    .update({
      ksef_invoice_id: inv.id,
      refund_status: null,
      amount: reading.gross,
      currency: reading.currency,
      doc_date: issue,
      counterparty: reading.sellerName,
      ai_invoice_number: reading.number,
      ai_contractor_nip: reading.sellerNip,
      ai_contractor_name: reading.sellerName,
      ai_net_amount: reading.net,
      ai_vat_amount: reading.vat,
      ai_gross_amount: reading.gross,
      purchase_ai_error: null,
    })
    .eq('id', doc.id)

  // Gotówka / karta / BLIK: zapłata; karta bez pokrycia na wyciągu → do zwrotu płacącemu
  const { applyPaidOnSpotToInvoice } = await import('@/lib/invoicing/paid-on-spot')
  const payment = await applyPaidOnSpotToInvoice(inv.id).catch(e => {
    console.error('[photo-purchase] płatność:', (e as Error).message)
    return null
  })
  const { data: after } = await supabase
    .from('ksef_imported_invoices')
    .select('refund_status')
    .eq('id', inv.id)
    .maybeSingle()
  if (!trusted) {
    await notifyToDescribe({
      companyId: doc.company_id,
      invoiceId: inv.id,
      submittedBy: (doc.uploaded_by as string | null) ?? null,
      seller: reading.sellerName,
      gross: reading.gross,
      currency: reading.currency,
      summary: reading.summary,
      suggestedProject: proposedProject
        ? (((projs ?? []).find(p => p.id === proposedProject)?.name as string | undefined) ?? null)
        : null,
    })
  }
  await startPendingPurchaseApprovalsQuietly(doc.company_id as string)

  // Pewny odczyt (pełne dane, zgodne kwoty, bez dubla, okres nierozliczony) = od razu w kosztach i VAT, jak dawniej.
  // Wątpliwości = zostaje szkicem do „Sprawdzone, zatwierdź”, a lista mówi, co sprawdzić.
  const approved = await autoApprovePurchase(supabase, {
    docId: doc.id,
    companyId: doc.company_id,
    invoiceId: inv.id,
    reading,
    // PDF i XML z systemu wystawcy czyta się pewniej niż zdjęcie
    isPdf: mime === 'application/pdf' || mime === 'application/xml',
    userId: (doc.uploaded_by as string | null) ?? null,
    fromEmail: doc.source === 'email',
    companyNip: (company?.nip as string | null | undefined) ?? null,
  }).catch(e => {
    console.error('[photo-purchase] zatwierdzenie:', (e as Error).message)
    return false
  })
  return {
    ok: true,
    invoiceId: inv.id,
    reading,
    payment,
    refund: (after?.refund_status as string | null) ?? null,
    toDescribe: !trusted,
    approved,
  }
}

async function autoApprovePurchase(
  supabase: ReturnType<typeof createServiceRoleClient>,
  o: {
    docId: string
    companyId: string
    invoiceId: string
    reading: PurchaseReading
    isPdf: boolean
    userId: string | null
    /** Plik z maila na adres firmy: nadawcy nie da się potwierdzić (S-02) */
    fromEmail?: boolean
    companyNip?: string | null
  },
): Promise<boolean> {
  const { purchaseDoubts, purchaseSourceDoubts, monthLabel } = await import('./late-period-core')
  const { periodOf, approvePurchase } = await import('./photo-review')
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: APP_TIME_ZONE })
  const doubts = purchaseDoubts(o.reading, { today, isPdf: o.isPdf })
  // Faktura z maila (każdy, kto zna adres skrzynki, może ją wysłać) i faktura na inny NIP nabywcy nie trafiają same
  // do kosztów i VAT: zostają szkicem do „Sprawdzone, zatwierdź” (S-02)
  doubts.push(
    ...purchaseSourceDoubts({
      fromEmail: o.fromEmail,
      buyerNip: o.reading.buyerNip,
      companyNip: o.companyNip,
      kind: o.reading.kind,
      foreign: o.reading.foreign,
    }),
  )
  // Odczyt dokumentu nie potwierdził, że faktura dotyczy firmy („Do weryfikacji”): tym bardziej nie księguje się sama
  if (o.reading.kind !== 'receipt') {
    const { data: doc, error } = await supabase
      .from('documents')
      .select('verification_status, verification_note')
      .eq('id', o.docId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (doc?.verification_status === 'to_verify' && !doubts.length)
      doubts.push((doc.verification_note as string | null) || 'Перевірте, чи документ стосується компанії')
  }
  if (o.reading.number && o.reading.sellerNip) {
    const { data: same } = await supabase
      .from('ksef_imported_invoices')
      .select('id')
      .eq('company_id', o.companyId)
      .eq('seller_nip', o.reading.sellerNip)
      .eq('invoice_number', o.reading.number)
      .neq('id', o.invoiceId)
      .limit(1)
    if (same?.length) doubts.push('Можливий дубль: такий самий рахунок (продавець і номер) уже є в Закупівлях')
  }
  const period = await periodOf(o.companyId, 'purchase', { issueDate: o.reading.issueDate }, supabase)
  if (period.reasons.length)
    doubts.push(
      `Період ${period.month ? monthLabel(period.month) : ''} уже закрито – затвердження підніме попередження`,
    )
  await supabase.from('documents').update({ photo_doubts: doubts }).eq('id', o.docId)
  if (doubts.length) return false
  const r = await approvePurchase(o.invoiceId, o.userId, { auto: true })
  return r.ok
}

/** Zaległe zdjęcia faktur / paragonów (dodane przed tą funkcją albo nieodczytane) – w tle i w codziennym cronie. */
export async function promotePendingPhotoPurchases(opts: { companyId?: string; deadline?: number; max?: number } = {}) {
  const supabase = createServiceRoleClient()
  const deadline = opts.deadline ?? Date.now() + 90_000
  let q = supabase
    .from('documents')
    .select('id')
    .in('document_type', [...PURCHASE_DOC_TYPES])
    .is('ksef_invoice_id', null)
    .is('duplicate_of', null)
    .is('sales_invoice_id', null)
    .is('related_invoice_id', null)
    .not('file_url', 'is', null)
    .or(`purchase_ai_at.is.null,purchase_ai_at.lt.${new Date(Date.now() - RETRY_MS).toISOString()}`)
    .order('created_at', { ascending: false })
    .limit(opts.max ?? 20)
  if (opts.companyId) q = q.eq('company_id', opts.companyId)
  const { data, error } = await q
  if (error) {
    // Baza bez migracji 102
    console.error('[photo-purchase] zaległe:', error.message)
    return { checked: 0, created: 0 }
  }
  let created = 0
  for (const d of data ?? []) {
    if (Date.now() > deadline) break
    const r = await promotePhotoPurchase(d.id as string).catch(
      e => ({ ok: false, error: (e as Error).message }) as PromoteResult,
    )
    if (r.ok) created++
  }
  return { checked: (data ?? []).length, created }
}

export interface FreshKsefRow {
  ksef_number: string
  invoice_number: string | null
  seller_nip: string | null
  gross_amount: number | string | null
  subject_type: string
  [k: string]: unknown
}

/**
 * Pobieranie z KSeF: faktura, która jest już w aplikacji ze zdjęcia, nie wstawia się drugi raz.
 * Faktura ze zdjęcia dostaje numer KSeF i dane z KSeF (XML pobierze się od nowa), opis i płatność zostają.
 * Zwraca wiersze, które trzeba wstawić.
 */
export async function claimPhotoInvoices<T extends FreshKsefRow>(companyId: string, rows: T[]): Promise<T[]> {
  const purchases = rows.filter(r => r.subject_type === 'Subject2')
  if (!purchases.length) return rows
  const supabase = createServiceRoleClient()
  const { data: photos, error } = await allRows(
    supabase
      .from('ksef_imported_invoices')
      .select('id, invoice_number, seller_nip, gross_amount')
      .eq('company_id', companyId)
      // Zdjęcia / maile i faktury dostarczone z MiSK (wystawione przez sprzedawcę w aplikacji) – wersja z KSeF je zastępuje
      .in('origin', ['photo', 'misk']),
  )
  if (error || !photos?.length) return rows
  const used = new Set<string>()
  const keep: T[] = []
  for (const r of rows) {
    const hit =
      r.subject_type === 'Subject2'
        ? photos.find(
            p =>
              !used.has(p.id) &&
              sameInvoice(
                { number: r.invoice_number, nip: r.seller_nip, gross: r.gross_amount as number },
                { number: p.invoice_number, nip: p.seller_nip, gross: p.gross_amount },
              ),
          )
        : null
    if (!hit) {
      keep.push(r)
      continue
    }
    used.add(hit.id)
    const patch: Record<string, unknown> = {
      origin: 'ksef',
      xml_content: null,
      xml_downloaded_at: null,
      xml_attempts: 0,
      xml_error: null,
      updated_at: new Date().toISOString(),
    }
    for (const k of [
      'ksef_number',
      'invoice_number',
      'issue_date',
      'invoicing_date',
      'acquisition_date',
      'permanent_storage_date',
      'seller_nip',
      'seller_name',
      'buyer_nip',
      'buyer_name',
      'buyer_identifier_type',
      'buyer_identifier_value',
      'net_amount',
      'vat_amount',
      'gross_amount',
      'currency',
      'invoicing_mode',
      'invoice_type',
      'form_code',
      'is_self_invoicing',
      'has_attachment',
      'invoice_hash',
    ]) {
      if (r[k] !== undefined && r[k] !== null) patch[k] = r[k]
    }
    const { error: e } = await supabase.from('ksef_imported_invoices').update(patch).eq('id', hit.id)
    if (e) {
      console.error('[photo-purchase] połączenie z KSeF:', e.message)
      keep.push(r)
    }
  }
  return keep
}

const METHOD_BY_LABEL: Record<string, PurchaseReading['paymentMethod']> = {
  gotówka: 'cash',
  karta: 'card',
  przelew: 'transfer',
  'мобільний платіж': 'mobile',
}

const PHOTO_COLS =
  'id, company_id, origin, xml_content, invoice_number, issue_date, seller_name, seller_nip, buyer_name, buyer_nip, invoice_type, kpir_category, currency, document_id, payment_status, paid_amount, cost_split, gross_amount, net_amount, vat_amount'

type PhotoRow = {
  id: string
  origin: string
  xml_content: string | null
  invoice_number: string
  issue_date: string | null
  seller_name: string | null
  seller_nip: string | null
  buyer_name: string | null
  buyer_nip: string | null
  invoice_type: string | null
  kpir_category: string | null
  currency: string | null
  document_id: string | null
  payment_status: string | null
  cost_split: boolean
}

/** Faktura ze zdjęcia zapisana w bazie → odczyt (z XML), żeby go poprawić i zbudować XML od nowa. */
function readingFromRow(inv: PhotoRow): PurchaseReading {
  const fa = inv.xml_content ? parseFaXml(inv.xml_content) : null
  const n = (v: string | undefined) => (v === undefined || v === '' ? null : Number(v))
  const lines: PurchaseLine[] = (fa?.lines ?? []).map(l => {
    const qty = n(l.qty) || 1
    const rate = l.rate ?? '20'
    const net = n(l.net) ?? 0
    const gross = n(l.gross) ?? round2(net * (1 + rateValue(rate)))
    return {
      name: l.name,
      unit: l.unit ?? 'szt.',
      quantity: qty,
      rate,
      net,
      vat: round2(gross - net),
      gross,
      unitNet: n(l.unitNet) ?? net / qty,
      unitGross: n(l.unitGross) ?? gross / qty,
    }
  })
  const t = totalsOf(lines)
  return {
    isPurchase: true,
    kind: inv.kpir_category === 'no_vat_deduction' ? 'receipt' : inv.invoice_type === 'VAT' ? 'invoice' : 'simplified',
    number: inv.invoice_number,
    wz: fa?.wz ?? [],
    issueDate: inv.issue_date,
    saleDate: fa?.saleDate ?? null,
    dueDate: fa?.payment?.dueDates[0] ?? null,
    sellerName: inv.seller_name,
    sellerNip: inv.seller_nip,
    sellerAddress: fa?.seller.address1 ?? null,
    sellerCountry: fa?.seller.country ?? null,
    sellerVatId: fa?.seller.idOther ?? null,
    foreign: !!fa?.seller.country && fa.seller.country !== 'UA',
    reverseCharge: false,
    buyerName: fa?.buyer.name ?? inv.buyer_name,
    buyerNip: fa?.buyer.nip ?? inv.buyer_nip,
    paymentMethod: (fa?.payment?.method && METHOD_BY_LABEL[fa.payment.method]) || null,
    paid: !!fa?.payment?.paid,
    paidDate: fa?.payment?.paidDate ?? null,
    lines,
    net: t.net,
    vat: t.vat,
    gross: t.gross,
    currency: inv.currency ?? 'UAH',
    summary: fa?.notes.find(x => x.startsWith('Opis: '))?.slice(6) ?? null,
    category: null,
    project: null,
    projectReason: null,
    confidence: 1,
    note: null,
  }
}

async function loadPhotoRow(invoiceId: string): Promise<PhotoRow | { error: string }> {
  const { data: inv } = await createServiceRoleClient()
    .from('ksef_imported_invoices')
    .select(PHOTO_COLS)
    .eq('id', invoiceId)
    .maybeSingle()
  if (!inv) return { error: 'Nie znaleziono faktury' }
  if (inv.origin !== 'photo')
    return { error: 'Poprawiać można tylko faktury ze zdjęć (faktura z KSeF jest oryginałem)' }
  return inv as unknown as PhotoRow
}

/**
 * Ręczna poprawka faktury ze zdjęcia: numer, data, sprzedawca i pozycje. Przelicza kwoty i XML
 * (podział na pozycje i magazyn biorą nowe pozycje).
 */
export async function updatePhotoInvoice(
  invoiceId: string,
  input: {
    number?: string | null
    issueDate?: string | null
    sellerName?: string | null
    sellerNip?: string | null
    lines: EditLineInput[]
  },
): Promise<{ ok: true } | { error: string }> {
  const supabase = createServiceRoleClient()
  const inv = await loadPhotoRow(invoiceId)
  if ('error' in inv) return inv
  const base = readingFromRow(inv)
  if (input.number !== undefined) base.number = input.number?.trim() || null
  if (input.issueDate !== undefined) base.issueDate = isoDate(input.issueDate) ?? inv.issue_date
  if (input.sellerName !== undefined) base.sellerName = input.sellerName?.trim() || null
  if (input.sellerNip !== undefined) base.sellerNip = (input.sellerNip ?? '').replace(/\D/g, '') || null
  if (base.sellerNip && !hasTaxIdLength(base.sellerNip)) return { error: TAX_ID_T.format }
  const r = readingFromEdit(base, input.lines)
  if (!r.lines.length || r.gross <= 0) return { error: 'Dodaj co najmniej jedną pozycję z kwotą' }
  const xml = buildPurchaseXml(r, { name: inv.buyer_name ?? '', nip: inv.buyer_nip })
  const patch = {
    invoice_number: r.number ?? inv.invoice_number,
    issue_date: r.issueDate,
    booking_date: r.issueDate,
    seller_name: r.sellerName ?? inv.seller_name,
    seller_nip: r.sellerNip,
    net_amount: r.net,
    vat_amount: r.vat,
    gross_amount: r.gross,
    xml_content: xml,
    updated_at: new Date().toISOString(),
    ...(inv.payment_status === 'paid' ? { paid_amount: r.gross } : {}),
  }
  const { error } = await supabase.from('ksef_imported_invoices').update(patch).eq('id', inv.id)
  if (error) return { error: safeErrorText(error.message) }
  // Podział na pozycje (projekty / kategorie) dotyczył starych pozycji – trzeba go ustawić od nowa
  if (inv.cost_split) {
    await supabase.from('invoice_line_allocations').delete().eq('invoice_id', inv.id)
    await supabase.from('ksef_imported_invoices').update({ cost_split: false }).eq('id', inv.id)
  }
  // Magazyn i ceny materiałów czytają pozycje jeszcze raz
  await supabase.from('warehouse_scans').delete().eq('ksef_invoice_id', inv.id)
  await supabase.from('costing_purchase_scans').delete().eq('ksef_invoice_id', inv.id)
  if (inv.document_id) {
    await supabase
      .from('documents')
      .update({
        amount: r.gross,
        ai_gross_amount: r.gross,
        ai_net_amount: r.net,
        ai_vat_amount: r.vat,
        ai_invoice_number: r.number,
        ai_contractor_nip: r.sellerNip,
        ai_contractor_name: r.sellerName,
        doc_date: r.issueDate,
      })
      .eq('id', inv.document_id)
  }
  return { ok: true }
}

export type PhotoPayMethod = 'cash' | 'card' | 'mobile' | 'transfer'

/**
 * Sposób zapłaty faktury / paragonu ze zdjęcia ustawiony ręcznie (AI nie odczytało albo się pomyliło).
 * Gotówka → zapłacona. Karta / BLIK → szukamy wydatku na wyciągu, a gdy go nie ma: „do zwrotu” (środki własne).
 * Przelew → do zapłaty (rozliczy ją wyciąg).
 */
export async function setPhotoPayment(
  invoiceId: string,
  method: PhotoPayMethod,
): Promise<{ ok: true; refund: string | null } | { error: string }> {
  const supabase = createServiceRoleClient()
  const inv = await loadPhotoRow(invoiceId)
  if ('error' in inv) return inv
  const { count } = await supabase
    .from('purchase_invoice_payments')
    .select('id', { count: 'exact', head: true })
    .eq('ksef_invoice_id', inv.id)
  if ((count ?? 0) > 0)
    return { error: 'Zapłata jest już powiązana z wyciągiem – najpierw odepnij ją w „Płatność z wyciągu”' }
  const r = readingFromRow(inv)
  r.paymentMethod = method
  r.paid = method !== 'transfer'
  r.paidDate = r.paid ? (r.paidDate ?? r.issueDate) : null
  const xml = buildPurchaseXml(r, { name: inv.buyer_name ?? '', nip: inv.buyer_nip })
  const { error } = await supabase
    .from('ksef_imported_invoices')
    .update({
      xml_content: xml,
      payment_status: 'unpaid',
      paid_amount: null,
      paid_at: null,
      payment_method: null,
      refund_status: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', inv.id)
  if (error) return { error: safeErrorText(error.message) }
  if (method === 'transfer') {
    await supabase.from('ksef_imported_invoices').update({ payment_method: 'user' }).eq('id', inv.id)
    return { ok: true, refund: null }
  }
  const { applyPaidOnSpotToInvoice } = await import('@/lib/invoicing/paid-on-spot')
  await applyPaidOnSpotToInvoice(inv.id)
  const { data: after } = await supabase
    .from('ksef_imported_invoices')
    .select('refund_status')
    .eq('id', inv.id)
    .maybeSingle()
  return { ok: true, refund: (after?.refund_status as string | null) ?? null }
}

/** Czy osoba może opisywać faktury zakupowe (uprawnienie „Faktury”: fakturzystka, właściciel). */
export async function canDescribePurchases(userId: string | null | undefined, companyId: string): Promise<boolean> {
  if (!userId) return false
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('role, permissions')
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .maybeSingle()
  if (!data) return false
  return effectivePermissions(String(data.role), (data.permissions as string[] | null) ?? null).includes('invoices')
}

/**
 * Nowa faktura / paragon do opisu: dzwonek w aplikacji firmy i push do osób z uprawnieniem „Faktury”
 * (fakturzystka, właściciel). Błędy tylko logujemy.
 */
async function notifyToDescribe(o: {
  companyId: string
  invoiceId: string
  submittedBy: string | null
  seller: string | null
  gross: number
  currency: string
  summary: string | null
  suggestedProject: string | null
}) {
  try {
    const supabase = createServiceRoleClient()
    const [{ data: who }, { data: members }] = await Promise.all([
      o.submittedBy
        ? supabase.from('users').select('name').eq('id', o.submittedBy).maybeSingle()
        : Promise.resolve({ data: null }),
      supabase.from('company_users').select('user_id, role, permissions').eq('company_id', o.companyId),
    ])
    const link = `/ksef/${o.invoiceId}?from=invoices`
    const amount = `${o.gross.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${o.currency === 'UAH' ? 'грн' : o.currency}`
    const title = `Рахунок для опису${who?.name ? ` od ${who.name}` : ''}: ${o.seller ?? 'zakup'}, ${amount}`
    const body = [
      o.summary,
      o.suggestedProject ? `AI пропонує проєкт: ${o.suggestedProject}` : 'Проєкт потрібно вибрати',
      'Перевірте, віднесіть до проєкту та затвердьте опис.',
    ]
      .filter(Boolean)
      .join('\n')
    const { error } = await supabase.from('client_notifications').insert({
      company_id: o.companyId,
      title,
      body,
      type: 'document_received',
      status: 'unread',
      metadata: { kind: 'purchase_to_describe', invoice_id: o.invoiceId, link },
    })
    if (error) console.error('[photo-purchase] powiadomienie:', error.message)
    const { sendPushToUser } = await import('@/lib/push/send')
    const ids = [
      ...new Set(
        (members ?? [])
          .filter(
            m =>
              m.user_id !== o.submittedBy &&
              effectivePermissions(String(m.role), (m.permissions as string[] | null) ?? null).includes('invoices'),
          )
          .map(m => m.user_id as string),
      ),
    ]
    await Promise.all(
      ids.map(id =>
        sendPushToUser(id, {
          title,
          body: body.split('\n')[0] || title,
          url: link,
          companyId: o.companyId,
          tag: `purchase-describe-${o.invoiceId}`,
        }).catch(() => 0),
      ),
    )
  } catch (e) {
    console.error('[photo-purchase] powiadomienie:', (e as Error).message)
  }
}

/**
 * Fakturzystka zatwierdza opis faktury: opcjonalnie projekt (null = koszt ogólny firmy).
 * Faktura znika z kolejki „Do opisu” i liczy się w projekcie.
 */
export async function markDescribed(
  invoiceId: string,
  userId: string,
  project: { set: boolean; id: string | null },
): Promise<{ ok: true } | { error: string }> {
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase
    .from('ksef_imported_invoices')
    .select('id, company_id, cost_split')
    .eq('id', invoiceId)
    .maybeSingle()
  if (!inv) return { error: 'Nie znaleziono faktury' }
  const patch: Record<string, unknown> = {
    description_status: 'described',
    described_by: userId,
    described_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }
  if (project.set) {
    if (project.id) {
      const { data: p } = await supabase.from('projects').select('company_id').eq('id', project.id).maybeSingle()
      if (!p || p.company_id !== inv.company_id) return { error: 'Nie znaleziono projektu' }
    }
    patch.project_id = project.id
    patch.project_ai = false
    if (inv.cost_split) {
      await supabase.from('invoice_line_allocations').delete().eq('invoice_id', inv.id)
      patch.cost_split = false
    }
  }
  const { error } = await supabase.from('ksef_imported_invoices').update(patch).eq('id', inv.id)
  if (error) return { error: safeErrorText(error.message) }
  // Faktura z podpowiedzią zapowiedzi zakupu opisana ręcznie → zapowiedź załatwiona
  const { settleSuggestedForInvoice } = await import('@/lib/purchases/notices')
  await settleSuggestedForInvoice(inv.id, userId).catch(() => undefined)
  // Zatwierdzenie opisu = dokument sprawdzony: szkic ze zdjęcia nie czeka już drugi raz na „Zatwierdź”
  // w karcie zdjęć (koszt i VAT miesiąca wystawienia). Gdy nie był szkicem – nic się nie zmienia.
  const { approvePurchase } = await import('./photo-review')
  const approved = await approvePurchase(inv.id, userId)
  if (!approved.ok) console.error('[photo-purchase] opis → zatwierdzenie:', approved.error)
  return { ok: true }
}

import { insertDocuments } from '@/lib/documents/store'
import { assertAiBudget } from '@/lib/ai/budget'
import { get } from '@vercel/blob'
import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { isEncryptedPdf, pageToLines, pdfPlainText, readPdfText } from '@/lib/pdf/text'
import { analyzeDocument } from './analyze'
import { normInvoiceNumber } from './invoice-match-core'
import { ksefNumberIn, pagesLabel, partsFromAi, splitInvoicePages, type BundlePart } from './bundle-core'
import { safeErrorText } from '@/lib/security/safe-error'
import { AI_MODELS } from '@/lib/ai/models'
import { todayInCountry } from '@/lib/today'

export * from './bundle-core'

/**
 * Plik zbiorczy faktur (wiele faktur w jednym PDF) z „Moich dokumentów”, Zakupów, maila i WhatsApp.
 *
 * 1. Wykrycie: podział stron po warstwie tekstowej (nagłówek „Faktura … nr”, numer KSeF), a skan bez tekstu
 *    dzieli AI. Jedna faktura na kilku stronach zostaje jedną fakturą.
 * 2. Zapis: plik zbiorczy zostaje w dokumentach (bundle_status = 'parent'), a każda faktura dostaje swój dokument
 *    z wyciętymi stronami PDF (bundle_status = 'pending').
 * 3. Odczyt w tle (cron /api/cron/invoice-bundles, uruchamiany od razu po zapisie): faktura z numerem KSeF, który
 *    już jest w KSeF, tylko się z nim łączy (bez AI i bez dubla). Pozostałe czyta AI: NIP firmy jako nabywca =
 *    Zakupy (opis jak dla zdjęć), jako sprzedawca = Sprzedaż (szkic, pewny odczyt od razu wystawiony).
 *    Dubel (ta sama faktura dodana wcześniej) i faktura już wystawiona w aplikacji też tylko się łączą.
 */

const MAX_PAGES = 400
/** Skan bez tekstu dzieli AI: najwyżej tyle stron */
const AI_MAX_PAGES = 100
const SPLIT_MODEL = process.env.DOCUMENT_AI_MODEL || AI_MODELS.fast
/** Odczyt części uznany za zawieszony po tym czasie (można spróbować ponownie) */
const STALE_MS = 10 * 60_000
/** Typy dokumentów, przy których szukamy wielu faktur w PDF */
export const BUNDLE_DOC_TYPES = ['invoice', 'cost_invoice', 'sales_invoice', 'receipt', 'other'] as const

type Supa = ReturnType<typeof createServiceRoleClient>

/** Faktury w PDF albo null, gdy to zwykły plik (jedna faktura, inny dokument, PDF zabezpieczony). Nigdy nie rzuca. */
export async function detectInvoiceBundle(
  bytes: Uint8Array,
  opts: { companyId?: string | null; userId?: string | null } = {},
): Promise<BundlePart[] | null> {
  try {
    if (isEncryptedPdf(bytes)) return null
    const { PDFDocument } = await import('pdf-lib')
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
    const count = doc.getPageCount()
    if (count < 2 || count > MAX_PAGES) return null
    const { pages } = await readPdfText(bytes, MAX_PAGES)
    const lines = pages.map(pageToLines)
    const byText = splitInvoicePages(lines)
    if (byText) return byText
    // PDF z tekstem, którego nie da się podzielić = jedna faktura albo inny dokument
    const textual = lines.filter(p => p.join(' ').replace(/\s+/g, '').length > 80).length
    if (textual >= count / 2 || count > AI_MAX_PAGES) return null
    return await aiSplit(bytes, count, opts.companyId ?? null, opts.userId ?? null)
  } catch (e) {
    console.error('[bundle] wykrywanie:', (e as Error).message)
    return null
  }
}

async function aiSplit(
  bytes: Uint8Array,
  count: number,
  companyId: string | null,
  userId: string | null,
): Promise<BundlePart[] | null> {
  const prompt = `Ten PDF (skan) ma ${count} stron. Sprawdź, czy to kilka osobnych faktur / rachunków / paragonów zeskanowanych razem.
Odpowiedz WYŁĄCZNIE JSON: {"invoices":[{"from":1,"to":1,"number":"FV/1/2026"}, ...]}
- każda faktura to kolejny zakres stron; zakresy po kolei, bez przerw, od strony 1 do ${count},
- faktura na kilku stronach (dalszy ciąg pozycji, podpisy) to jeden zakres,
- "number": numer faktury albo null,
- gdy to jedna faktura albo inny dokument (umowa, wyciąg, protokół): {"invoices":[]}.`
  try {
    await assertAiBudget(companyId)
    const { text, usage } = await generateText({
      model: SPLIT_MODEL,
      abortSignal: AbortSignal.timeout(60_000),
      maxOutputTokens: 4_000,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'file', data: bytes, mediaType: 'application/pdf' },
            { type: 'text', text: prompt },
          ],
        },
      ],
    })
    await recordAiTokens({ companyId, userId, source: 'documents', model: SPLIT_MODEL, usage })
    const m = text.match(/\{[\s\S]*\}/)
    if (!m) return null
    const j = JSON.parse(m[0]) as { invoices?: { from?: unknown; to?: unknown; number?: unknown }[] }
    return Array.isArray(j.invoices) ? partsFromAi(j.invoices, count) : null
  } catch (e) {
    console.error('[bundle] podział AI:', (e as Error).message)
    return null
  }
}

const safeName = (s: string) =>
  s
    .replace(/\.pdf$/i, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 60) || 'plik'

async function inPool<T>(items: T[], size: number, fn: (item: T, i: number) => Promise<void>) {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        await fn(items[i], i)
      }
    }),
  )
}

export interface SavedBundle {
  parent: Record<string, unknown>
  /** Faktury zapisane jako osobne dokumenty */
  count: number
  /** Te same faktury powtórzone w pliku (pominięte) */
  repeated: number
}

/**
 * Zapis pliku zbiorczego: dokument-plik zbiorczy (już wgrany do Blob) i po jednym dokumencie na fakturę
 * z jej stronami PDF. Odczyt faktur rusza w tle (startBundleProcessing).
 */
export async function saveInvoiceBundle(opts: {
  companyId: string
  userId: string
  bytes: Uint8Array
  fileName: string
  parts: BundlePart[]
  /** Plik zbiorczy w Blob */
  file: { path: string; url: string }
  source?: 'whatsapp' | 'email' | null
  description?: string | null
  projectId?: string | null
}): Promise<SavedBundle | { error: string }> {
  const supabase = createServiceRoleClient()
  const now = new Date()
  const month = todayInCountry(now).slice(0, 7)
  // Ta sama faktura dwa razy w jednym pliku: zapisujemy raz
  const seen = new Set<string>()
  const parts = opts.parts.filter(p => {
    const key = p.ksef ?? normInvoiceNumber(p.number)
    if (!key) return true
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const repeated = opts.parts.length - parts.length
  const common = {
    company_id: opts.companyId,
    mime_type: 'application/pdf',
    status: 'received',
    uploaded_by: opts.userId,
    month,
    project_id: opts.projectId ?? null,
    description: opts.description ?? null,
    is_test_data: false,
    ...(opts.source ? { source: opts.source } : {}),
  }
  const { data: parent, error } = await insertDocuments(supabase, {
    ...common,
    file_name: `Plik zbiorczy: ${parts.length} faktur – ${opts.fileName}`.slice(0, 200),
    original_file_name: opts.fileName,
    document_type: 'other',
    file_path: opts.file.path,
    file_url: opts.file.url,
    file_size: opts.bytes.length,
    verification_status: 'ok',
    verification_note: `Plik zbiorczy rozdzielony na ${parts.length} faktur – każda jest osobnym dokumentem i trafia do Faktur (sprzedaż albo zakupy).${repeated ? ` Powtórzone w pliku: ${repeated} (dodane raz).` : ''}`,
    bundle_status: 'parent',
  })
    .select()
    .single()
  if (error || !parent) return { error: safeErrorText(error?.message) || 'Nie udało się zapisać pliku zbiorczego' }

  const { PDFDocument } = await import('pdf-lib')
  const src = await PDFDocument.load(opts.bytes, { ignoreEncryption: true })
  const dir = opts.file.path.split('/').slice(0, -1).join('/')
  const base = safeName(opts.fileName)
  const stamp = Date.now()
  const rows: (Record<string, unknown> | null)[] = new Array(parts.length).fill(null)
  await inPool(parts, 6, async (p, i) => {
    try {
      const out = await PDFDocument.create()
      const pages = await out.copyPages(
        src,
        Array.from({ length: p.to - p.from + 1 }, (_, k) => p.from - 1 + k),
      )
      pages.forEach(pg => out.addPage(pg))
      const bytes = await out.save()
      const label = pagesLabel(p)
      const path = `${dir}/${stamp}-${i + 1}-${base}-str-${label}.pdf`
      const blob = await putPrivateFile(path, Buffer.from(bytes), 'application/pdf')
      rows[i] = {
        ...common,
        file_name: `Faktura ${p.number ?? `ze str. ${label}`} (z pliku ${opts.fileName})`.slice(0, 200),
        original_file_name: `${base}-str-${label}.pdf`,
        document_type: 'invoice',
        file_path: path,
        file_url: blob.url,
        file_size: bytes.length,
        verification_note: 'Faktura z pliku zbiorczego – czeka na odczyt',
        bundle_id: parent.id,
        bundle_pages: label,
        bundle_status: 'pending',
      }
    } catch (e) {
      console.error('[bundle] wycinanie stron:', (e as Error).message)
    }
  })
  const ready = rows.filter((r): r is Record<string, unknown> => !!r)
  for (let i = 0; i < ready.length; i += 100) {
    const { error: e } = await insertDocuments(supabase, ready.slice(i, i + 100))
    if (e) {
      console.error('[bundle] zapis faktur:', e.message)
      return { error: safeErrorText(e.message) }
    }
  }
  return { parent, count: ready.length, repeated }
}

/** Uruchamia odczyt faktur z plików zbiorczych w tle (osobne wywołanie z dłuższym limitem czasu). */
export async function startBundleProcessing(): Promise<void> {
  const secret = process.env.CRON_SECRET
  if (!secret) return
  const { startCronJob } = await import('@/lib/cron/self-call')
  await startCronJob('/api/cron/invoice-bundles', secret)
}

export type PartResult = 'ksef' | 'duplicate' | 'linked' | 'purchase' | 'sale' | 'other' | 'skipped' | 'error'

const PART_COLS =
  'id, company_id, file_path, file_url, description, file_name, bundle_status, bundle_claimed_at, ksef_invoice_id, duplicate_of, sales_invoice_id, uploaded_by, created_at, project_id'

async function partBytes(doc: { file_path: string | null; file_url: string | null }): Promise<Uint8Array | null> {
  const path =
    doc.file_path || (doc.file_url?.startsWith('/api/files/') ? doc.file_url.slice('/api/files/'.length) : null)
  if (!path) return null
  const f = await get(path, { access: 'private' }).catch(() => null)
  if (!f || f.statusCode !== 200 || !f.stream) return null
  return new Uint8Array(await new Response(f.stream).arrayBuffer())
}

const KIND_NAME: Record<string, string> = {
  sales_invoice: 'Faktura sprzedaży',
  cost_invoice: 'Faktura zakupu',
  receipt: 'Paragon',
  invoice: 'Faktura',
}

/** Odczyt jednej faktury z pliku zbiorczego. Bezpieczne przy wielokrotnym wywołaniu. */
export async function processBundlePart(documentId: string): Promise<PartResult> {
  const supabase = createServiceRoleClient()
  const staleBefore = new Date(Date.now() - STALE_MS).toISOString()
  const { data: claimed } = await supabase
    .from('documents')
    .update({ bundle_claimed_at: new Date().toISOString() })
    .eq('id', documentId)
    .eq('bundle_status', 'pending')
    .or(`bundle_claimed_at.is.null,bundle_claimed_at.lt.${staleBefore}`)
    .select(PART_COLS)
  const doc = claimed?.[0]
  if (!doc) return 'skipped'
  const finish = async (status: 'done' | 'error', patch: Record<string, unknown> = {}, error?: string) => {
    await supabase
      .from('documents')
      .update({
        ...patch,
        bundle_status: status,
        bundle_error: error ? error.slice(0, 300) : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', doc.id)
  }
  try {
    // Powiązana w międzyczasie (np. przegląd po pobraniu z KSeF)
    if (doc.ksef_invoice_id || doc.duplicate_of || doc.sales_invoice_id) {
      await finish('done')
      return 'linked'
    }
    const bytes = await partBytes(doc)
    if (!bytes) {
      await finish(
        'error',
        { verification_status: 'to_verify', verification_note: 'Nie udało się pobrać pliku faktury' },
        'Brak pliku',
      )
      return 'error'
    }
    const text = await pdfPlainText(bytes, 20).catch(() => null)
    const ksef = text ? ksefNumberIn(text) : null
    return await readPart(supabase, doc, bytes, text, ksef, finish)
  } catch (e) {
    const msg = (e as Error).message
    console.error('[bundle] odczyt faktury:', msg)
    await finish(
      'error',
      {
        verification_status: 'to_verify',
        verification_note: 'Nie udało się odczytać faktury z pliku zbiorczego – sprawdź ją',
      },
      msg,
    )
    return 'error'
  }
}

type Doc = Record<string, unknown> & { id: string; company_id: string }
type Finish = (status: 'done' | 'error', patch?: Record<string, unknown>, error?: string) => Promise<void>

async function readPart(
  supabase: Supa,
  doc: Doc,
  bytes: Uint8Array,
  text: string | null,
  ksef: string | null,
  finish: Finish,
): Promise<PartResult> {
  // 1. Numer KSeF, który już jest w KSeF: tylko łączymy (bez AI, bez dubla)
  if (ksef) {
    const { data: found } = await supabase
      .from('ksef_imported_invoices')
      .select(
        'id, subject_type, invoice_number, issue_date, gross_amount, currency, seller_name, seller_nip, buyer_name, buyer_nip',
      )
      .eq('company_id', doc.company_id)
      .eq('ksef_number', ksef)
      .in('subject_type', ['Subject1', 'Subject2'])
      .order('subject_type', { ascending: true })
      .limit(1)
    const k = found?.[0]
    if (k) {
      const sale = k.subject_type === 'Subject1'
      const party = sale ? k.buyer_name : k.seller_name
      await finish('done', {
        document_type: sale ? 'sales_invoice' : 'cost_invoice',
        ksef_invoice_id: k.id,
        superseded_at: new Date().toISOString(),
        file_name:
          `${sale ? 'Faktura sprzedaży' : 'Faktura zakupu'} ${k.invoice_number}${party ? ` – ${party}` : ''}`.slice(
            0,
            200,
          ),
        amount: k.gross_amount,
        currency: k.currency ?? 'UAH',
        doc_date: k.issue_date,
        month: k.issue_date ? String(k.issue_date).slice(0, 7) : undefined,
        counterparty: party,
        ai_invoice_number: k.invoice_number,
        ai_issue_date: k.issue_date,
        ai_contractor_nip: sale ? k.buyer_nip : k.seller_nip,
        ai_contractor_name: party,
        ai_gross_amount: k.gross_amount,
        ai_currency: k.currency,
        verification_status: 'ok',
        verification_note: `Jest w KSeF (${ksef}) – połączono z fakturą z KSeF, nie liczy się drugi raz`,
      })
      return 'ksef'
    }
  }

  // 2. Odczyt AI (tekst z PDF, a bez tekstu sam plik): kto kupuje, kto sprzedaje, numer, kwota
  const { data: company } = await supabase.from('companies').select('name, nip').eq('id', doc.company_id).maybeSingle()
  const analysis = await analyzeDocument({
    file: { bytes, mime: 'application/pdf', name: String(doc.file_name ?? 'faktura.pdf') },
    company: { name: company?.name ?? '', nip: company?.nip ?? null },
    hint: [doc.description as string | null],
    companyId: doc.company_id,
    userId: (doc.uploaded_by as string | null) ?? null,
    text,
  })
  const type =
    analysis.kind === 'invoice' || analysis.kind === 'receipt'
      ? analysis.companyRole === 'seller'
        ? 'sales_invoice'
        : analysis.companyRole === 'buyer'
          ? analysis.kind === 'receipt'
            ? 'receipt'
            : 'cost_invoice'
          : 'invoice'
      : analysis.kind === 'other' || !analysis.kind
        ? 'invoice'
        : 'other'
  const name = KIND_NAME[type] ?? 'Dokument'
  await supabase
    .from('documents')
    .update({
      document_type: type,
      file_name:
        `${name}${analysis.number ? ` ${analysis.number}` : ''}${analysis.counterparty ? ` – ${analysis.counterparty}` : ''}`.slice(
          0,
          200,
        ),
      amount: analysis.amount,
      currency: analysis.amount === null ? null : (analysis.currency ?? 'UAH'),
      doc_date: analysis.date,
      month: analysis.date ? analysis.date.slice(0, 7) : undefined,
      counterparty: analysis.counterparty,
      verification_status: analysis.verification,
      verification_note: analysis.note,
      tax_authority: analysis.authority,
      ai_invoice_number: analysis.number,
      ai_issue_date: analysis.date,
      ai_contractor_nip: analysis.counterpartyNip,
      ai_contractor_name: analysis.counterparty,
      ai_gross_amount: analysis.amount,
      ai_currency: analysis.currency,
      ai_confidence: analysis.confidence,
    })
    .eq('id', doc.id)

  // 3. Dubel albo ta sama faktura już w KSeF / w Fakturach: tylko łączymy
  if (analysis.number && ['sales_invoice', 'cost_invoice', 'invoice'].includes(type)) {
    const { applyInvoiceMatch, findDuplicateDoc, findInvoiceMatch } = await import('./invoice-match')
    const key = {
      id: doc.id,
      company_id: doc.company_id,
      document_type: type,
      ai_invoice_number: analysis.number,
      ai_contractor_nip: analysis.counterpartyNip,
      amount: analysis.amount,
      created_at: doc.created_at as string,
    }
    const dup = await findDuplicateDoc(key)
    if (dup) {
      await finish('done', { duplicate_of: dup.id })
      return 'duplicate'
    }
    const m = await findInvoiceMatch(key)
    if (m.ksef || m.sales) {
      await applyInvoiceMatch(key, m)
      await finish('done')
      return 'linked'
    }
  }

  // 4. Zapłacono gotówką / kartą (koszt)
  if (analysis.payment) {
    const { applyPaidOnSpotToDocument } = await import('@/lib/invoicing/paid-on-spot')
    await applyPaidOnSpotToDocument(doc.id, analysis.payment).catch(() => null)
  }

  // 5. Zakup → Faktury → Zakupy (opis AI), sprzedaż → szkic w Faktury → Sprzedaż (pewny odczyt od razu wystawiony)
  if (type === 'cost_invoice' || type === 'receipt') {
    const { promotePhotoPurchase } = await import('./photo-purchase')
    const r = await promotePhotoPurchase(doc.id)
    await finish('done', {}, r.ok || r.skipped ? undefined : r.error)
    return 'purchase'
  }
  if (type === 'sales_invoice') {
    const { draftPhotoSale } = await import('./photo-review')
    const r = await draftPhotoSale(doc.id)
    // Faktura wystawiona w innym programie z numerem KSeF: zapisujemy numer, żeby nie wysłać jej drugi raz
    if (r.ok && ksef) {
      await supabase
        .from('sales_invoices')
        .update({ ksef_number: ksef, ksef_status: 'accepted', ksef_accepted_at: new Date().toISOString() })
        .eq('id', r.invoiceId)
        .is('ksef_number', null)
    }
    await finish('done', {}, r.ok || r.skipped ? undefined : r.error)
    return 'sale'
  }
  await finish('done')
  return 'other'
}

/** Zaległe faktury z plików zbiorczych (po kilka naraz, do limitu czasu). Zwraca liczby i to, czy coś zostało. */
export async function processPendingBundleParts(opts: { companyId?: string; deadline: number; concurrency?: number }) {
  const supabase = createServiceRoleClient()
  const done: Record<string, number> = {}
  let left = false
  while (Date.now() < opts.deadline) {
    let q = supabase
      .from('documents')
      .select('id')
      .eq('bundle_status', 'pending')
      .or(`bundle_claimed_at.is.null,bundle_claimed_at.lt.${new Date(Date.now() - STALE_MS).toISOString()}`)
      .order('created_at', { ascending: true })
      .limit(opts.concurrency ?? 4)
    if (opts.companyId) q = q.eq('company_id', opts.companyId)
    const { data, error } = await q
    if (error) {
      console.error('[bundle] zaległe:', error.message)
      break
    }
    if (!data?.length) return { done, left: false }
    await Promise.all(
      data.map(async d => {
        const r = await processBundlePart(d.id as string).catch(() => 'error' as const)
        done[r] = (done[r] ?? 0) + 1
      }),
    )
    left = true
  }
  if (left) {
    const { count } = await supabase
      .from('documents')
      .select('id', { count: 'exact', head: true })
      .eq('bundle_status', 'pending')
    left = (count ?? 0) > 0
  }
  return { done, left }
}

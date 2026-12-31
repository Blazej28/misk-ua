import { createServiceRoleClient } from '@/lib/supabase/server'
import { newRequestKey, parseRequestKey } from '@/lib/http/request-key'
import { offsetSum, type OffsetInput } from '@/lib/invoicing/offset'
import { PAID_TEXTS } from '@/lib/invoicing/paid-status-texts'
import { round2 } from '@/lib/utils'
import { grossDue } from '@/lib/invoicing/due'
import { todayWarsaw } from '@/lib/hr/contract-period'

/**
 * Płatności (częściowe) i kaucja gwarancyjna dla faktur sprzedaży.
 *
 * Faktura sprzedaży może być wystawiona w aplikacji (sales_invoices, source 'app'),
 * pobrana z KSeF (ksef_imported_invoices z subject_type='Subject1', source 'ksef')
 * albo przeniesiona z poprzedniego programu (archived_invoices, source 'archive').
 * Wszystkie wpłaty są w sales_invoice_payments; paid_amount i payment_status na fakturze
 * są zawsze przeliczane z tej tabeli przez recalcPayments().
 *
 * Kaucja (retention_amount) to część brutto, którą kontrahent zatrzymuje do końca
 * okresu gwarancji. Faktura z zapłaconym wszystkim poza kaucją ma status 'partial'
 * i w UI pokazuje się jako „kaucja zatrzymana”.
 */

export type InvoiceSource = 'app' | 'ksef' | 'archive'
export interface InvoiceRef {
  source: InvoiceSource
  id: string
}

export interface PaymentTarget {
  source: InvoiceSource
  id: string
  company_id: string
  number: string | null
  ksef_number?: string | null
  buyer_name: string | null
  buyer_nip: string | null
  issue_date: string | null
  due_date: string | null
  currency: string
  gross: number
  /** Suma wystawionych korekt na minus (≤ 0): do zapłaty jest gross + corrections */
  corrections?: number
  /** Netto (do potrąceń liczonych od netto); null, gdy nieznane */
  net?: number | null
  /** Suma potrąceń wg umowy projektu (kaucje + koszty), gdy faktura ma umowę i nie ma jeszcze rozpisania */
  expected_deductions?: number
  paid_amount: number
  payment_status: string
  retention_amount: number
  retention_due_date: string | null
  retention_released_at: string | null
  project_id: string | null
  status: string
}

/** Notatka wpłaty z „Rozliczona kompensatą / potrąceniem” (tekst kraju). */
const OFFSET_NOTE = PAID_TEXTS.offsetNote

export function parseRef(source: unknown, id: unknown): InvoiceRef | null {
  if ((source !== 'app' && source !== 'ksef' && source !== 'archive') || typeof id !== 'string' || !id) return null
  return { source, id }
}

/** Kolumna w sales_invoice_payments / sales_invoice_attachments wskazująca fakturę. */
export function refColumn(source: InvoiceSource) {
  return source === 'app' ? 'invoice_id' : source === 'ksef' ? 'ksef_invoice_id' : 'archived_invoice_id'
}

/** Faktura, do której należy wiersz wpłaty (z aplikacji, KSeF albo z archiwum poprzedniego programu). */
export function refOfPayment(p: {
  invoice_id?: string | null
  ksef_invoice_id?: string | null
  archived_invoice_id?: string | null
}): InvoiceRef | null {
  if (p.invoice_id) return { source: 'app', id: p.invoice_id }
  if (p.ksef_invoice_id) return { source: 'ksef', id: p.ksef_invoice_id }
  if (p.archived_invoice_id) return { source: 'archive', id: p.archived_invoice_id }
  return null
}

export function tableFor(source: InvoiceSource) {
  return source === 'app' ? 'sales_invoices' : source === 'ksef' ? 'ksef_imported_invoices' : 'archived_invoices'
}

const APP_COLS =
  'id, company_id, number, ksef_number, buyer_name, buyer_nip, issue_date, due_date, currency, gross_total, corrections_total, net_total, paid_amount, payment_status, retention_amount, retention_due_date, retention_released_at, project_id, status'
const ARCHIVE_COLS =
  'id, company_id, kind, number, counterparty_name, counterparty_nip, issue_date, due_date, currency, gross_amount, net_amount, paid_amount, payment_status, retention_amount, retention_due_date, retention_released_at'
const KSEF_COLS =
  'id, company_id, invoice_number, ksef_number, buyer_name, buyer_nip, issue_date, currency, gross_amount, corrections_total, net_amount, paid_amount, payment_status, retention_amount, retention_due_date, retention_released_at, project_id, subject_type'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toTarget(source: InvoiceSource, r: any): PaymentTarget {
  if (source === 'archive') {
    return {
      source,
      id: r.id,
      company_id: r.company_id,
      number: r.number ?? null,
      buyer_name: r.counterparty_name ?? null,
      buyer_nip: r.counterparty_nip ?? null,
      issue_date: r.issue_date ?? null,
      due_date: r.due_date ?? null,
      currency: r.currency ?? 'UAH',
      gross: Number(r.gross_amount ?? 0),
      net: r.net_amount == null ? null : Number(r.net_amount),
      paid_amount: Number(r.paid_amount ?? 0),
      payment_status: r.payment_status ?? 'unpaid',
      retention_amount: Number(r.retention_amount ?? 0),
      retention_due_date: r.retention_due_date ?? null,
      retention_released_at: r.retention_released_at ?? null,
      project_id: null,
      status: 'issued',
    }
  }
  return {
    source,
    id: r.id,
    company_id: r.company_id,
    number: (source === 'app' ? r.number : r.invoice_number) ?? null,
    ksef_number: r.ksef_number ?? null,
    buyer_name: r.buyer_name ?? null,
    buyer_nip: r.buyer_nip ?? null,
    issue_date: r.issue_date ?? null,
    due_date: r.due_date ?? null,
    currency: r.currency ?? 'UAH',
    gross: Number((source === 'app' ? r.gross_total : r.gross_amount) ?? 0),
    corrections: Number(r.corrections_total ?? 0),
    net:
      (source === 'app' ? r.net_total : r.net_amount) == null
        ? null
        : Number(source === 'app' ? r.net_total : r.net_amount),
    paid_amount: Number(r.paid_amount ?? 0),
    payment_status: r.payment_status ?? 'unpaid',
    retention_amount: Number(r.retention_amount ?? 0),
    retention_due_date: r.retention_due_date ?? null,
    retention_released_at: r.retention_released_at ?? null,
    project_id: r.project_id ?? null,
    status: source === 'app' ? r.status : 'issued',
  }
}

export const TARGET_COLUMNS = { app: APP_COLS, ksef: KSEF_COLS, archive: ARCHIVE_COLS }

export async function loadTarget(ref: InvoiceRef): Promise<PaymentTarget | null> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from(tableFor(ref.source))
    .select(TARGET_COLUMNS[ref.source])
    .eq('id', ref.id)
    .maybeSingle()
  if (!data) return null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (ref.source === 'ksef' && (data as any).subject_type !== 'Subject1') return null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (ref.source === 'archive' && (data as any).kind !== 'sale') return null
  return toTarget(ref.source, data)
}

/** Ile klient ma zapłacić razem: brutto po korektach na minus. */
export const targetDue = (t: Pick<PaymentTarget, 'gross' | 'corrections'>) =>
  grossDue({ gross_total: t.gross, corrections_total: t.corrections })

/** Status płatności z kwot (corrections – korekty na minus, ≤ 0). 'partial' obejmuje też fakturę z zatrzymaną kaucją. */
export function paymentStatusFor(gross: number, paid: number, corrections = 0): 'unpaid' | 'partial' | 'paid' {
  if (gross > 0 && paid > 0.005 && paid >= gross + corrections - 0.005) return 'paid'
  if (paid > 0.005) return 'partial'
  return 'unpaid'
}

/** Rozbicie kwot faktury na to, co płatne teraz, i kaucję. */
export function paymentSummary(t: Pick<PaymentTarget, 'gross' | 'corrections' | 'paid_amount' | 'retention_amount'>) {
  const gross = round2(t.gross)
  // Korekta na minus zmniejsza kwotę do zapłaty; przy korekcie do zera nie zostaje nic
  const total = t.corrections ? Math.max(0, targetDue(t)) : gross
  const retention = round2(Math.min(Math.max(t.retention_amount, 0), total))
  const paid = round2(t.paid_amount)
  const dueNow = round2(total - retention)
  const remainingNow = round2(Math.max(0, dueNow - paid))
  const retentionPaid = round2(Math.max(0, Math.min(retention, paid - dueNow)))
  const retentionHeld = round2(retention - retentionPaid)
  const remaining = round2(Math.max(0, total - paid))
  return {
    gross,
    /** Do zapłaty razem, po korektach na minus */
    total,
    retention,
    paid,
    dueNow,
    remainingNow,
    retentionHeld,
    remaining,
    retentionWithheld: retention > 0 && remainingNow === 0 && retentionHeld > 0,
  }
}

/** Przelicza paid_amount, payment_status (i paid_at) faktury z sales_invoice_payments. */
export async function recalcPayments(ref: InvoiceRef) {
  const supabase = createServiceRoleClient()
  const readRows = async () => {
    const { data, error } = await supabase
      .from('sales_invoice_payments')
      .select('id, amount, payment_date, kind, method, note')
      .eq(refColumn(ref.source), ref.id)
    if (error) throw new Error(error.message)
    return data ?? []
  }
  const fingerprint = (rows: { id?: unknown; amount?: unknown }[]) =>
    rows
      .map(r => `${r.id}:${Number(r.amount)}`)
      .sort()
      .join('|')
  let rows = await readRows()
  // Dwie wpłaty naraz (wyciąg i PayU, dwie osoby): wolniejsze przeliczenie mogło nadpisać nowszą sumę starszą.
  // Po zapisie sprawdzamy, czy wpłaty się nie zmieniły; jeśli tak – liczymy jeszcze raz (test).
  for (let attempt = 0; ; attempt++) {
    const target = await loadTarget(ref)
    if (!target) return null
    const paid = round2(rows.reduce((s, r) => s + Number(r.amount), 0))
    const status = paymentStatusFor(target.gross, paid, target.corrections)
    const lastDate =
      rows
        .map(r => r.payment_date as string)
        .sort()
        .pop() ?? null
    const releaseDate =
      rows
        .filter(r => r.kind === 'retention_release')
        .map(r => r.payment_date as string)
        .sort()
        .pop() ?? null
    const update: Record<string, unknown> = {
      paid_amount: paid,
      // Część rozliczona kompensatą / potrąceniem (bez korekt in minus) – odróżnia od przelewu i gotówki
      offset_amount: offsetSum(rows),
      payment_status: status,
      paid_at: status === 'paid' ? lastDate : null,
      retention_released_at: target.retention_amount > 0 && status === 'paid' ? (releaseDate ?? lastDate) : null,
    }
    if (ref.source === 'app') update.updated_at = new Date().toISOString()
    const { error: upErr } = await supabase.from(tableFor(ref.source)).update(update).eq('id', ref.id)
    if (upErr) throw new Error(upErr.message)
    const after = await readRows()
    if (fingerprint(after) === fingerprint(rows) || attempt >= 4)
      return { ...target, paid_amount: paid, payment_status: status, offset_amount: update.offset_amount as number }
    rows = after
  }
}

/**
 * Szybkie „zapłacona / niezapłacona” z listy faktur.
 * Zapłacona: dopisuje wpłatę na brakującą kwotę. Niezapłacona: usuwa ręczne wpłaty.
 */
export async function markPaid(ref: InvoiceRef, paid: boolean, userId: string | null) {
  return (await markPaidUndoable(ref, paid, userId)).invoice
}

/** Co trzeba odwrócić po „Cofnij”: dopisana wpłata albo usunięte wpłaty (do przywrócenia). */
export interface MarkPaidUndo {
  added_id?: string | null
  /** Klucz tego „Cofnij”: przywrócone wpłaty zapisują się raz, także po drugim kliknięciu */
  key?: string
  removed?: Record<string, unknown>[]
}

/** Jak markPaid, ale zwraca też dane do „Cofnij” (przycisk w powiadomieniu po zmianie statusu). */
export async function markPaidUndoable(ref: InvoiceRef, paid: boolean, userId: string | null) {
  const supabase = createServiceRoleClient()
  const t = await loadTarget(ref)
  if (!t) throw new Error('Nie znaleziono faktury')
  const undo: MarkPaidUndo = {}
  if (paid) {
    const missing = round2(targetDue(t) - t.paid_amount)
    if (missing > 0) {
      const { data, error } = await supabase
        .from('sales_invoice_payments')
        .insert({
          company_id: t.company_id,
          [refColumn(ref.source)]: ref.id,
          amount: missing,
          // dzień w Polsce (po północy UTC ma jeszcze poprzedni dzień – metoda kasowa, odsetki)
          payment_date: todayWarsaw(),
          method: 'transfer',
          kind:
            t.retention_amount > 0 && t.paid_amount >= targetDue(t) - t.retention_amount - 0.005
              ? 'retention_release'
              : 'payment',
          note: 'Oznaczono jako zapłaconą',
          source: 'manual',
          created_by: userId,
        })
        .select('id')
        .single()
      if (error) throw new Error(error.message)
      undo.added_id = (data?.id as string | undefined) ?? null
      // Idempotencja: dwa równoczesne „zapłacona” (podwójne kliknięcie, WhatsApp i aplikacja) widziały tę samą brakującą
      // kwotę i dopisały ją dwa razy. Zostaje najstarsza z takich wpłat z ostatniej minuty, nasza nadwyżka znika.
      if (undo.added_id) undo.added_id = await dropDuplicateMarkPaid(ref, undo.added_id)
    }
  } else {
    const { data, error } = await supabase
      .from('sales_invoice_payments')
      .delete()
      .eq(refColumn(ref.source), ref.id)
      .in('source', ['manual', 'import'])
      .select('amount, payment_date, method, kind, note, offset_doc, source, created_by')
    if (error) throw new Error(error.message)
    undo.removed = (data ?? []) as Record<string, unknown>[]
    undo.key = newRequestKey()
  }
  return { invoice: await recalcPayments(ref), undo }
}

/** Zostaje najstarsza z jednakowych wpłat z ostatniej minuty (`same` zawęża do tej samej kwoty i dokumentu). */
async function dropDuplicateMarkPaid(
  ref: InvoiceRef,
  addedId: string,
  note = 'Oznaczono jako zapłaconą',
  same?: { amount: number; offset_doc: string | null; payment_date: string },
): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const since = new Date(Date.now() - 60_000).toISOString()
  const { data } = await supabase
    .from('sales_invoice_payments')
    .select('id, created_at, amount, offset_doc, payment_date')
    .eq(refColumn(ref.source), ref.id)
    .eq('source', 'manual')
    .eq('note', note)
    .gte('created_at', since)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
  const rows = (
    (data ?? []) as { id: string; amount: number; offset_doc: string | null; payment_date: string }[]
  ).filter(
    r =>
      !same ||
      (round2(Number(r.amount)) === same.amount &&
        (r.offset_doc ?? null) === same.offset_doc &&
        r.payment_date === same.payment_date),
  )
  if (rows.length < 2 || rows[0].id === addedId) return addedId
  await supabase.from('sales_invoice_payments').delete().eq('id', addedId)
  return null
}

/**
 * „Rozliczona kompensatą / potrąceniem” z menu znaczka płatności: wpłata method 'compensation'
 * na podaną kwotę (najwyżej to, co zostało), z dokumentem przeciwstawnym. Zwraca dane do „Cofnij”.
 */
export async function markOffsetUndoable(ref: InvoiceRef, input: OffsetInput, userId: string | null) {
  const supabase = createServiceRoleClient()
  const t = await loadTarget(ref)
  if (!t) throw new Error('Nie znaleziono faktury')
  const missing = round2(targetDue(t) - t.paid_amount)
  if (missing <= 0.005) throw new Error('Faktura jest już rozliczona')
  const amount = round2(Math.min(input.amount, missing))
  const { data, error } = await supabase
    .from('sales_invoice_payments')
    .insert({
      company_id: t.company_id,
      [refColumn(ref.source)]: ref.id,
      amount,
      payment_date: input.date,
      method: 'compensation',
      kind:
        t.retention_amount > 0 && t.paid_amount >= targetDue(t) - t.retention_amount - 0.005
          ? 'retention_release'
          : 'payment',
      note: OFFSET_NOTE,
      offset_doc: input.doc,
      source: 'manual',
      created_by: userId,
    })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  const undo: MarkPaidUndo = { added_id: (data?.id as string | undefined) ?? null }
  // Podwójne kliknięcie / dwie karty: ta sama kompensata (kwota, data, dokument) zapisana drugi raz znika (AR1-N11)
  if (undo.added_id)
    undo.added_id = await dropDuplicateMarkPaid(ref, undo.added_id, OFFSET_NOTE, {
      amount,
      offset_doc: input.doc,
      payment_date: input.date,
    })
  return { invoice: await recalcPayments(ref), undo }
}

const UNDO_METHODS = ['transfer', 'cash', 'card', 'compensation', 'other']
const UNDO_KINDS = ['payment', 'retention_release']

/** „Cofnij” po szybkim oznaczeniu: usuwa dopisaną wpłatę albo przywraca usunięte ręczne wpłaty. */
export async function undoMarkPaid(ref: InvoiceRef, undo: MarkPaidUndo, userId: string | null) {
  const supabase = createServiceRoleClient()
  const t = await loadTarget(ref)
  if (!t) throw new Error('Nie znaleziono faktury')
  if (typeof undo.added_id === 'string' && undo.added_id) {
    const { error } = await supabase
      .from('sales_invoice_payments')
      .delete()
      .eq('id', undo.added_id)
      .eq(refColumn(ref.source), ref.id)
      .eq('source', 'manual')
    if (error) throw new Error(error.message)
  }
  const key = parseRequestKey(undo.key)
  const rows = (Array.isArray(undo.removed) ? undo.removed : [])
    .slice(0, 200)
    .map((r, i) => {
      const amount = round2(Number(r.amount))
      const date =
        typeof r.payment_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.payment_date) ? r.payment_date : null
      if (!amount || !Number.isFinite(amount) || !date) return null
      return {
        company_id: t.company_id,
        [refColumn(ref.source)]: ref.id,
        amount,
        payment_date: date,
        method: UNDO_METHODS.includes(String(r.method)) ? String(r.method) : 'transfer',
        kind: UNDO_KINDS.includes(String(r.kind)) ? String(r.kind) : 'payment',
        note: typeof r.note === 'string' ? r.note.slice(0, 500) : null,
        offset_doc: typeof r.offset_doc === 'string' ? r.offset_doc.slice(0, 200) : null,
        source: r.source === 'import' ? 'import' : 'manual',
        // Autor przywróconej wpłaty: osoba, która kliknęła „Cofnij” (nie wartość od przeglądarki) – L4, przegląd 15.12
        created_by: userId,
        request_key: key ? `${key}:${i}` : null,
      }
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
  if (rows.length) {
    const { error } = await supabase
      .from('sales_invoice_payments')
      .upsert(rows, { onConflict: 'company_id,request_key', ignoreDuplicates: true })
    if (error) throw new Error(error.message)
  }
  return recalcPayments(ref)
}

/** Data przypomnienia: data zakończenia + X lat + Y miesięcy (koniec miesiąca, gdy dzień nie istnieje). */
export function addYearsMonths(date: string, years: number, months: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const total = m - 1 + (years || 0) * 12 + (months || 0)
  const ny = y + Math.floor(total / 12)
  const nm = total % 12
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate()
  const day = Math.min(d, lastDay)
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

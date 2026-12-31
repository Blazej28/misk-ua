import { createServiceRoleClient } from '@/lib/supabase/server'
import { applyPurchaseMatch } from '@/lib/bank/purchase'
import { syncTxCoverage } from '@/lib/documents/payment'
import type { BankTx } from '@/lib/bank/matching'
import { shouldAskOwn } from '@/lib/ksef/not-mine-core'
import {
  addDays,
  cardWindow,
  freeDebit,
  otherPaidDate,
  pickCardTx,
  spotPaymentFromXml,
  statementCovers,
  txFree,
  type RefundStatus,
  type SpotPayment,
} from './paid-on-spot-core'
import { todayInCountry } from '@/lib/today'

export * from './paid-on-spot-core'

/**
 * Stała procedura dla każdego nowego dokumentu kosztowego (faktura z KSeF, paragon / faktura z WhatsApp,
 * „Dodaj dokument”): gdy dokument mówi „zapłacono gotówką / kartą / BLIK-iem”, oznaczamy go jako zapłacony.
 * Karta i BLIK: szukamy wydatku na wyciągu firmy — jest wolny, to go wiążemy; nie ma, choć wyciąg obejmuje
 * ten dzień → refund_status = 'to_refund' (do zwrotu płacącemu). Brak wyciągu → 'no_statement' i ponowne
 * sprawdzenie po wczytaniu wyciągu (saveStatement) oraz w codziennym cronie.
 */

const TX_COLS =
  'id, company_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, status, matched_amount'

type StatementRange = { min: string | null; max: string | null; failed?: boolean }
/** Zakres dat wyciągów firmy zapamiętany na jeden przebieg (dla wielu faktur tej samej firmy to jedno pytanie). */
type RangeCache = Map<string, StatementRange>

async function statementRange(companyId: string, cache?: RangeCache): Promise<StatementRange> {
  const known = cache?.get(companyId)
  if (known) return known
  const range = await readStatementRange(companyId)
  // Błąd odczytu nie może zostać na cały przebieg – przy następnej fakturze pytamy jeszcze raz
  if (!range.failed) cache?.set(companyId, range)
  return range
}

async function readStatementRange(companyId: string): Promise<StatementRange> {
  const supabase = createServiceRoleClient()
  const [a, b] = await Promise.all([
    supabase
      .from('bank_transactions')
      .select('booking_date')
      .eq('company_id', companyId)
      .order('booking_date', { ascending: true })
      .limit(1),
    supabase
      .from('bank_transactions')
      .select('booking_date')
      .eq('company_id', companyId)
      .order('booking_date', { ascending: false })
      .limit(1),
  ])
  return {
    min: (a.data?.[0]?.booking_date as string) ?? null,
    max: (b.data?.[0]?.booking_date as string) ?? null,
    failed: !!a.error || !!b.error,
  }
}

/** Wydatek kartą na wyciągu firmy i czy wyciąg w ogóle obejmuje ten dzień. */
async function cardOnStatement(companyId: string, gross: number, date: string, currency: string, ranges?: RangeCache) {
  const supabase = createServiceRoleClient()
  const w = cardWindow(date)
  if (ranges) {
    // Przebieg po wielu fakturach: gdy żadna operacja firmy nie może wpaść w okno dat, nie pytamy bazy o wydatek
    const r = await statementRange(companyId, ranges)
    if (!r.failed && (!r.min || !r.max || w.to < r.min || w.from > r.max))
      return { tx: null, free: false, covers: statementCovers(r, date) }
  }
  const { data } = await supabase
    .from('bank_transactions')
    .select(TX_COLS)
    .eq('company_id', companyId)
    .gte('booking_date', w.from)
    .lte('booking_date', w.to)
    .gte('amount', -(gross + 0.01))
    .lte('amount', -(gross - 0.01))
    .limit(50)
  const txs = ((data ?? []) as BankTx[]).filter(t => (t.currency || 'UAH') === (currency || 'UAH'))
  const tx = pickCardTx(
    txs.map(t => ({ ...t, amount: Number(t.amount), matched_amount: Number(t.matched_amount ?? 0) })),
    gross,
    date,
  )
  const free = !!tx && txFree(tx) >= gross - 0.01
  const covers = tx ? true : statementCovers(await statementRange(companyId, ranges), date)
  return { tx, free, covers }
}

/**
 * „Czy to zakup firmy?”: faktura z KSeF jest zapłacona, a wydatku nie ma na koncie firmy → pytanie do właściciela
 * (np. prywatny bilet kupiony na koncie sklepu z NIP-em firmy). Szukamy szerzej niż przy karcie (14 dni w obie strony).
 */
async function askIfNotFromCompany(
  inv: Parameters<typeof shouldAskOwn>[0] & {
    id: string
    company_id: string
    gross_amount?: unknown
    currency?: string | null
  },
  date: string,
  covers: boolean,
) {
  const today = todayInCountry()
  if ((inv.currency ?? 'UAH') !== 'UAH' || !shouldAskOwn(inv, { found: false, covers }, today)) return
  const gross = Number(inv.gross_amount ?? 0)
  const { data, error } = await createServiceRoleClient()
    .from('bank_transactions')
    .select(TX_COLS)
    .eq('company_id', inv.company_id)
    .gte('booking_date', addDays(date, -14))
    .lte('booking_date', addDays(date, 14))
    .gte('amount', -(gross + 0.01))
    .lte('amount', -(gross - 0.01))
    .limit(200)
  if (error) return
  // Wydatek wyjaśnia fakturę tylko wtedy, gdy jest wolny: rozliczony z inną fakturą nie może zapłacić także tej
  if (freeDebit(data as BankTx[], gross, date)) return
  const { askOwnPurchase } = await import('@/lib/ksef/not-mine-server')
  await askOwnPurchase(inv)
}

const refundFor = (found: boolean, covers: boolean): RefundStatus | null =>
  found ? null : covers ? 'to_refund' : 'no_statement'

const INVOICE_COLS =
  'id, company_id, subject_type, review_status, payment_status, paid_amount, gross_amount, currency, issue_date, xml_content, payment_method, refund_status, origin, booking_type, private_status, not_mine_at, own_check, submitted_by'

/**
 * Faktura zakupowa z KSeF: oznacza ją jako zapłaconą, gdy XML mówi „zapłacono gotówką / kartą / BLIK-iem”.
 * Tylko faktury jeszcze nieopłacone i bez decyzji użytkownika (payment_method puste). Zwraca sposób albo null.
 */
export async function applyPaidOnSpotToInvoice(
  invoiceId: string,
  ranges?: RangeCache,
): Promise<SpotPayment['method'] | null> {
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase
    .from('ksef_imported_invoices')
    .select(INVOICE_COLS)
    .eq('id', invoiceId)
    .maybeSingle()
  if (!inv || inv.subject_type !== 'Subject2' || inv.payment_method) return null
  if (inv.payment_status && inv.payment_status !== 'unpaid') return null
  if (Number(inv.paid_amount ?? 0) > 0 || ['rejected', 'hidden'].includes(inv.review_status)) return null
  const gross = Number(inv.gross_amount ?? 0)
  if (gross <= 0) return null
  // Dostawca z kontem przedpłatowym (np. karta paliwowa Orlen): faktura schodzi z salda przedpłaty,
  // a nie jest „zapłacona kartą” do szukania na wyciągu
  const { settleInvoiceFromPrepaid } = await import('@/lib/bank/prepaid')
  if (await settleInvoiceFromPrepaid(inv.id).catch(() => false)) return null
  const sp = spotPaymentFromXml(inv.xml_content, inv.issue_date)
  if (!sp) {
    const other = otherPaidDate(inv.xml_content, inv.issue_date)
    if (other)
      await askIfNotFromCompany(inv, other, statementCovers(await statementRange(inv.company_id, ranges), other))
    return null
  }
  const date = sp.date ?? inv.issue_date ?? todayInCountry()
  const now = new Date().toISOString()

  if (sp.method === 'cash') {
    await supabase
      .from('ksef_imported_invoices')
      .update({
        payment_status: 'paid',
        paid_amount: gross,
        paid_at: date,
        payment_method: 'cash',
        refund_status: null,
        updated_at: now,
      })
      .eq('id', inv.id)
      .eq('payment_status', 'unpaid')
    return 'cash'
  }

  const bank = await cardOnStatement(inv.company_id, gross, date, inv.currency ?? 'UAH', ranges)
  if (bank.tx && bank.free) {
    await applyPurchaseMatch(bank.tx as BankTx, [{ id: inv.id, amount: gross }], null)
    await supabase
      .from('ksef_imported_invoices')
      .update({ payment_method: sp.method, refund_status: null })
      .eq('id', inv.id)
    return sp.method
  }
  await supabase
    .from('ksef_imported_invoices')
    .update({
      payment_status: 'paid',
      paid_amount: gross,
      paid_at: date,
      payment_method: sp.method,
      refund_status: refundFor(!!bank.tx, bank.covers),
      updated_at: now,
    })
    .eq('id', inv.id)
    .eq('payment_status', 'unpaid')
  if (!bank.free) await askIfNotFromCompany(inv, date, bank.covers)
  return sp.method
}

/**
 * Dokument z „Moje dokumenty” (WhatsApp, „Dodaj dokument”): paragon / faktura zapłacona gotówką,
 * kartą albo BLIK-iem (odczyt AI). Karta: wiąże wolny wydatek z wyciągu albo oznacza „do zwrotu”.
 */
export async function applyPaidOnSpotToDocument(documentId: string, sp: SpotPayment | null) {
  if (!sp) return null
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase
    .from('documents')
    .select('id, company_id, amount, currency, doc_date, bank_transaction_id, payment_method')
    .eq('id', documentId)
    .maybeSingle()
  if (!doc || doc.payment_method) return null
  const date = sp.date ?? doc.doc_date ?? todayInCountry()
  const gross = Math.abs(Number(doc.amount ?? 0))
  if (sp.method === 'cash' || gross <= 0) {
    await supabase
      .from('documents')
      .update({ payment_method: sp.method, paid_at: date, refund_status: null })
      .eq('id', doc.id)
    return sp.method
  }
  const bank = await cardOnStatement(doc.company_id, gross, date, doc.currency ?? 'UAH')
  const link = bank.tx && bank.free && !doc.bank_transaction_id ? bank.tx.id : null
  await supabase
    .from('documents')
    .update({
      payment_method: sp.method,
      paid_at: date,
      refund_status: refundFor(!!bank.tx || !!doc.bank_transaction_id, bank.covers),
      ...(link ? { bank_transaction_id: link } : {}),
    })
    .eq('id', doc.id)
  if (link) await syncTxCoverage(link)
  return sp.method
}

/**
 * Ponowne sprawdzenie kart „do zwrotu” / „brak wyciągu” (po wczytaniu wyciągu i codziennie).
 * Znaleziony wydatek: wiążemy go i zdejmujemy oznaczenie. „Zwrócono” (refunded) zostaje bez zmian.
 */
export async function recheckSpotRefunds(companyId?: string, ranges: RangeCache = new Map()) {
  const supabase = createServiceRoleClient()
  const out = { checked: 0, found: 0, toRefund: 0 }

  let qi = supabase
    .from('ksef_imported_invoices')
    .select(
      'id, company_id, subject_type, review_status, gross_amount, currency, paid_at, issue_date, refund_status, origin, booking_type, private_status, not_mine_at, own_check, submitted_by',
    )
    .in('refund_status', ['to_refund', 'no_statement'])
    .limit(500)
  if (companyId) qi = qi.eq('company_id', companyId)
  const { data: invs } = await qi
  for (const inv of invs ?? []) {
    out.checked++
    const gross = Number(inv.gross_amount ?? 0)
    const date = inv.paid_at ?? inv.issue_date
    if (!date || gross <= 0) continue
    const bank = await cardOnStatement(inv.company_id, gross, date, inv.currency ?? 'UAH', ranges)
    if (bank.tx && bank.free) {
      // Faktura była oznaczona jako zapłacona bez wyciągu: zapłatę liczymy od nowa z operacji bankowej
      await supabase
        .from('ksef_imported_invoices')
        .update({ paid_amount: null, payment_status: 'unpaid' })
        .eq('id', inv.id)
      await applyPurchaseMatch(bank.tx as BankTx, [{ id: inv.id, amount: gross }], null)
    }
    const next = refundFor(!!bank.tx, bank.covers)
    if (next !== inv.refund_status)
      await supabase.from('ksef_imported_invoices').update({ refund_status: next }).eq('id', inv.id)
    // Płatność się znalazła i jest wolna: pytanie „Czy to zakup firmy?” znika samo
    if (bank.free && inv.own_check === 'ask')
      await supabase.from('ksef_imported_invoices').update({ own_check: null }).eq('id', inv.id).eq('own_check', 'ask')
    if (!bank.free) await askIfNotFromCompany(inv, date, bank.covers)
    if (bank.tx) out.found++
    if (next === 'to_refund') out.toRefund++
  }

  let qd = supabase
    .from('documents')
    .select('id, company_id, amount, currency, paid_at, doc_date, bank_transaction_id, refund_status')
    .in('refund_status', ['to_refund', 'no_statement'])
    .limit(500)
  if (companyId) qd = qd.eq('company_id', companyId)
  const { data: docs } = await qd
  for (const doc of docs ?? []) {
    out.checked++
    const gross = Math.abs(Number(doc.amount ?? 0))
    const date = doc.paid_at ?? doc.doc_date
    if (!date || gross <= 0) continue
    const bank = await cardOnStatement(doc.company_id, gross, date, doc.currency ?? 'UAH', ranges)
    const link = bank.tx && bank.free && !doc.bank_transaction_id ? bank.tx.id : null
    const next = refundFor(!!bank.tx || !!doc.bank_transaction_id, bank.covers)
    if (next !== doc.refund_status || link) {
      await supabase
        .from('documents')
        .update({ refund_status: next, ...(link ? { bank_transaction_id: link } : {}) })
        .eq('id', doc.id)
    }
    if (link) await syncTxCoverage(link)
    if (bank.tx) out.found++
    if (next === 'to_refund') out.toRefund++
  }
  return out
}

/**
 * Zaległe faktury z KSeF: nieopłacone faktury zakupowe z XML, w którym jest „Zaplacono 1”.
 * Wołane po pobraniu XML (cron ksef-xml) i codziennie; potem ponowne sprawdzenie kart.
 */
export async function runPaidOnSpotBackfill(deadline = Date.now() + 60_000, companyId?: string) {
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('ksef_imported_invoices')
    .select('id')
    .eq('subject_type', 'Subject2')
    .eq('payment_status', 'unpaid')
    .is('payment_method', null)
    .ilike('xml_content', '%Zaplacono>1<%')
    .order('issue_date', { ascending: false })
    .limit(1000)
  if (companyId) q = q.eq('company_id', companyId)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  const out = {
    candidates: (data ?? []).length,
    cash: 0,
    card: 0,
    mobile: 0,
    recheck: null as Awaited<ReturnType<typeof recheckSpotRefunds>> | null,
  }
  const ranges: RangeCache = new Map()
  for (const r of data ?? []) {
    if (Date.now() > deadline) break
    const m = await applyPaidOnSpotToInvoice(r.id as string, ranges).catch(e => {
      console.error('[paid-on-spot]', (e as Error).message)
      return null
    })
    if (m) out[m]++
  }
  if (Date.now() < deadline) out.recheck = await recheckSpotRefunds(companyId, ranges)
  return out
}

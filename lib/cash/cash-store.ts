import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  BANK_CASH_WORDS,
  buildLedger,
  cashBankKind,
  isBranchCashFee,
  type CashEntry,
  type CashLedger,
  type CashMove,
} from './cash-core'
import { CASH_CURRENCY, CASH_T } from './cash-texts'
import { round2 } from '@/lib/utils'

/**
 * Stan kasy firmy: odczyt pozycji gotówkowych z faktur, dokumentów i wyciągów oraz wpisów
 * z company_cash_entries (stan początkowy, ręczne KP/KW, „Nie licz”, „Licz do kasy”).
 */

type Db = ReturnType<typeof createServiceRoleClient>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>

const PAGE = 1000

/** Wszystkie wiersze zapytania (strony po 1000). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function all(
  build: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: { message: string } | null }>,
): Promise<Row[]> {
  const out: Row[] = []
  for (let from = 0; from < 50000; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < PAGE) break
  }
  return out
}

/** Wiersze z kolumną `col` należącą do `ids` (zapytania po 200 id). */
async function byIds(db: Db, table: string, cols: string, col: string, ids: string[]): Promise<Row[]> {
  const out: Row[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db
      .from(table)
      .select(cols)
      .in(col, ids.slice(i, i + 200))
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as unknown as Row[]))
  }
  return out
}

const sameCurrency = (c: unknown) => !c || String(c).toUpperCase() === CASH_CURRENCY
const day = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 10) : null)

/** Wpisy użytkownika; bez tabeli (migracja jeszcze nieuruchomiona) — pusta lista, saldo liczy się z faktur i wyciągów. */
export async function loadEntries(db: Db, companyId: string): Promise<CashEntry[]> {
  try {
    const rows = await all((f, t) =>
      db
        .from('company_cash_entries')
        .select('id, kind, entry_date, amount, description, ref_type, ref_id')
        .eq('company_id', companyId)
        .is('deleted_at', null)
        .order('entry_date')
        .order('id')
        .range(f, t),
    )
    return rows.map(r => ({ ...r, amount: Number(r.amount) })) as CashEntry[]
  } catch (e) {
    if (/company_cash_entries/.test((e as Error).message)) return []
    throw e
  }
}

export interface CashSuggestion {
  id: string
  date: string
  amount: number
  title: string | null
  counterparty: string | null
}

export interface CashResult extends CashLedger {
  currency: string
  suggestions: CashSuggestion[]
  otherCurrency: number
}

export async function loadCash(companyId: string): Promise<CashResult> {
  const db = createServiceRoleClient()
  const moves: CashMove[] = []
  let otherCurrency = 0
  const or = BANK_CASH_WORDS.flatMap(w => [`title.ilike.*${w}*`, `counterparty_name.ilike.*${w}*`]).join(',')

  // Wszystkie źródła pobieramy naraz (wcześniej po kolei: ~10 zapytań jedno po drugim), liczenie bez zmian
  const [entries, purchases, docs, pays, sales, ksefSales, bankRows] = await Promise.all([
    loadEntries(db, companyId),
    // 1. Zakupy zapłacone gotówką (faktury zakupowe z KSeF, zdjęcia, import)
    all((f, t) =>
      db
        .from('ksef_imported_invoices')
        .select(
          'id, invoice_number, seller_name, issue_date, paid_at, currency, gross_amount, paid_amount, payment_status, review_status',
        )
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject2')
        .eq('payment_method', 'cash')
        .in('payment_status', ['paid', 'partial'])
        .order('id')
        .range(f, t),
    ),
    // 2. Dokumenty z płatnością gotówką (paragony spoza KSeF), które nie są fakturą z listy zakupów
    all((f, t) =>
      db
        .from('documents')
        .select(
          'id, file_name, counterparty, amount, currency, doc_date, paid_at, ksef_invoice_id, bank_transaction_id',
        )
        .eq('company_id', companyId)
        .eq('payment_method', 'cash')
        .is('ksef_invoice_id', null)
        .is('bank_transaction_id', null)
        .not('amount', 'is', null)
        .order('id')
        .range(f, t),
    ),
    // 3. Sprzedaż: wpłaty gotówką na fakturach (bez powiązania z wyciągiem)
    all((f, t) =>
      db
        .from('sales_invoice_payments')
        .select('id, invoice_id, ksef_invoice_id, amount, payment_date, method, bank_transaction_id')
        .eq('company_id', companyId)
        .eq('method', 'cash')
        .is('bank_transaction_id', null)
        .order('id')
        .range(f, t),
    ),
    // 4. Faktury sprzedaży „gotówka” oznaczone jako zapłacone bez zapisanej wpłaty
    all((f, t) =>
      db
        .from('sales_invoices')
        .select(
          'id, number, buyer_name, issue_date, paid_at, currency, gross_total, paid_amount, payment_status, status, ksef_number',
        )
        .eq('company_id', companyId)
        .eq('payment_method', 'cash')
        .in('payment_status', ['paid', 'partial'])
        .order('id')
        .range(f, t),
    ),
    // 5. Faktury sprzedaży pobrane z KSeF / zaimportowane, „gotówka” i zapłacone, bez zapisanej wpłaty
    all((f, t) =>
      db
        .from('ksef_imported_invoices')
        .select(
          'id, invoice_number, buyer_name, issue_date, paid_at, currency, gross_amount, paid_amount, review_status, ksef_number',
        )
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .eq('payment_method', 'cash')
        .in('payment_status', ['paid', 'partial'])
        .order('id')
        .range(f, t),
    ),
    // 6. Wyciągi: wypłaty z bankomatu / wpłaty gotówki + operacje dołączone ręcznie
    all((f, t) =>
      db
        .from('bank_transactions')
        .select('id, booking_date, amount, currency, title, counterparty_name, bank_account_id')
        .eq('company_id', companyId)
        .or(`${or},title.ilike.wypłata,title.ilike.wyplata`)
        .order('id')
        .range(f, t),
    ),
  ])
  const livePurchases = purchases.filter(p => p.review_status !== 'rejected' && p.review_status !== 'hidden')
  const appIds = [...new Set(pays.map(p => p.invoice_id).filter(Boolean))] as string[]
  const ksefIds = [...new Set(pays.map(p => p.ksef_invoice_id).filter(Boolean))] as string[]
  const liveSales = sales.filter(s => s.status !== 'draft' && s.status !== 'cancelled')
  const salesKsefNumbers = new Set(liveSales.map(s => s.ksef_number).filter(Boolean))
  const liveKsefSales = ksefSales.filter(
    s =>
      s.review_status !== 'rejected' &&
      s.review_status !== 'hidden' &&
      !(s.ksef_number && salesKsefNumbers.has(s.ksef_number)),
  )
  const includedIds = entries
    .filter(e => e.kind === 'include' && e.ref_type === 'bank_tx' && e.ref_id)
    .map(e => e.ref_id!)
  const known = new Set(bankRows.map(r => r.id as string))
  const extra = includedIds.filter(id => !known.has(id))
  // Zapytania zależne od powyższych (po id) – też naraz
  const [purchasePays, appInvRows, ksefInvRows, salesPays, ksefSalesPays, extraBank] = await Promise.all([
    byIds(
      db,
      'purchase_invoice_payments',
      'ksef_invoice_id, bank_transaction_id',
      'ksef_invoice_id',
      livePurchases.map(p => p.id),
    ),
    byIds(db, 'sales_invoices', 'id, number, buyer_name, currency', 'id', appIds),
    byIds(db, 'ksef_imported_invoices', 'id, invoice_number, buyer_name, currency', 'id', ksefIds),
    byIds(
      db,
      'sales_invoice_payments',
      'invoice_id',
      'invoice_id',
      liveSales.map(s => s.id),
    ),
    byIds(
      db,
      'sales_invoice_payments',
      'ksef_invoice_id',
      'ksef_invoice_id',
      liveKsefSales.map(s => s.id),
    ),
    extra.length
      ? byIds(
          db,
          'bank_transactions',
          'id, booking_date, amount, currency, title, counterparty_name, company_id',
          'id',
          extra,
        )
      : Promise.resolve([] as Row[]),
  ])
  // Zapłacone z rachunku (powiązane z operacją z wyciągu) — nie z kasy
  const paidFromBank = new Set(purchasePays.filter(r => r.bank_transaction_id).map(r => r.ksef_invoice_id as string))
  for (const p of livePurchases) {
    if (paidFromBank.has(p.id)) continue
    if (!sameCurrency(p.currency)) {
      otherCurrency++
      continue
    }
    const paid = Number(p.paid_amount ?? 0)
    const amt = paid > 0 ? paid : Number(p.gross_amount ?? 0)
    const date = day(p.paid_at) ?? day(p.issue_date)
    if (!amt || !date) continue
    moves.push({
      key: `purchase:${p.id}`,
      date,
      amount: round2(-amt),
      source: 'purchase',
      label: CASH_T.purchase(p.invoice_number ?? null),
      counterparty: p.seller_name ?? null,
      ref_type: 'purchase',
      ref_id: p.id,
      href: `/ksef/${p.id}`,
    })
  }

  // 2. Dokumenty z płatnością gotówką
  for (const d of docs) {
    if (!sameCurrency(d.currency)) {
      otherCurrency++
      continue
    }
    const date = day(d.paid_at) ?? day(d.doc_date)
    const amt = Number(d.amount ?? 0)
    if (!amt || !date) continue
    moves.push({
      key: `document:${d.id}`,
      date,
      amount: round2(-Math.abs(amt)),
      source: 'document',
      label: CASH_T.document(d.file_name ?? null),
      counterparty: d.counterparty ?? null,
      ref_type: 'document',
      ref_id: d.id,
    })
  }

  // 3. Sprzedaż: wpłaty gotówką na fakturach
  const appInv = new Map(appInvRows.map(r => [r.id as string, r]))
  const ksefInv = new Map(ksefInvRows.map(r => [r.id as string, r]))
  for (const p of pays) {
    const inv = p.invoice_id ? appInv.get(p.invoice_id) : ksefInv.get(p.ksef_invoice_id)
    if (!sameCurrency(inv?.currency)) {
      otherCurrency++
      continue
    }
    const date = day(p.payment_date)
    if (!date || !Number(p.amount)) continue
    moves.push({
      key: `sale_payment:${p.id}`,
      date,
      amount: round2(Number(p.amount)),
      source: 'sale',
      label: CASH_T.sale(inv ? (inv.number ?? inv.invoice_number ?? null) : null),
      counterparty: inv?.buyer_name ?? null,
      ref_type: 'sale_payment',
      ref_id: p.id,
      href: p.invoice_id ? `/invoices/${p.invoice_id}` : `/ksef/${p.ksef_invoice_id}`,
    })
  }

  // 4. Faktury sprzedaży „gotówka” oznaczone jako zapłacone bez zapisanej wpłaty
  const withPayments = new Set<string>()
  for (const r of salesPays) withPayments.add(r.invoice_id)
  for (const s of liveSales) {
    if (withPayments.has(s.id)) continue
    if (!sameCurrency(s.currency)) {
      otherCurrency++
      continue
    }
    const paid = Number(s.paid_amount ?? 0)
    const amt = paid > 0 ? paid : Number(s.gross_total ?? 0)
    const date = day(s.paid_at) ?? day(s.issue_date)
    if (!amt || !date) continue
    moves.push({
      key: `sale_invoice:${s.id}`,
      date,
      amount: round2(amt),
      source: 'sale',
      label: CASH_T.sale(s.number ?? null),
      counterparty: s.buyer_name ?? null,
      ref_type: 'sale_invoice',
      ref_id: s.id,
      href: `/invoices/${s.id}`,
    })
  }

  // 5. Faktury sprzedaży z KSeF / importu, „gotówka” i zapłacone, bez zapisanej wpłaty
  const ksefWithPayments = new Set(ksefSalesPays.map(r => r.ksef_invoice_id as string))
  for (const s of liveKsefSales) {
    if (ksefWithPayments.has(s.id)) continue
    if (!sameCurrency(s.currency)) {
      otherCurrency++
      continue
    }
    const paid = Number(s.paid_amount ?? 0)
    const amt = paid > 0 ? paid : Number(s.gross_amount ?? 0)
    const date = day(s.paid_at) ?? day(s.issue_date)
    if (!amt || !date) continue
    moves.push({
      key: `ksef_sale:${s.id}`,
      date,
      amount: round2(amt),
      source: 'sale',
      label: CASH_T.sale(s.invoice_number ?? null),
      counterparty: s.buyer_name ?? null,
      ref_type: 'ksef_sale',
      ref_id: s.id,
      href: `/ksef/${s.id}`,
    })
  }

  // 6. Wyciągi: wypłaty z bankomatu / wpłaty gotówki + operacje dołączone ręcznie
  // dni (na rachunku) z prowizją za wypłatę gotówki w kasie banku
  const branchFeeDays = new Set(
    bankRows.filter(r => isBranchCashFee(r.title)).map(r => `${r.bank_account_id ?? ''}|${day(r.booking_date)}`),
  )
  if (extra.length) bankRows.push(...extraBank.filter(r => r.company_id === companyId))
  const included = new Map(
    entries.filter(e => e.kind === 'include' && e.ref_type === 'bank_tx' && e.ref_id).map(e => [e.ref_id!, e.id]),
  )
  const suggestions: CashSuggestion[] = []
  for (const b of bankRows) {
    const amount = Number(b.amount ?? 0)
    const date = day(b.booking_date)
    if (!amount || !date) continue
    if (!sameCurrency(b.currency)) continue
    const kind = cashBankKind(
      b.title,
      b.counterparty_name,
      amount,
      branchFeeDays.has(`${b.bank_account_id ?? ''}|${date}`),
    )
    const manual = included.has(b.id)
    if (kind === 'withdrawal' || kind === 'deposit' || manual) {
      moves.push({
        key: `bank_tx:${b.id}`,
        date,
        // wypłata z rachunku (−) zwiększa kasę, wpłata na rachunek (+) ją zmniejsza
        amount: round2(-amount),
        source: 'bank',
        label:
          kind === 'withdrawal' ? CASH_T.bankWithdrawal : kind === 'deposit' ? CASH_T.bankDeposit : CASH_T.bankManual,
        counterparty: [b.title, b.counterparty_name].filter(Boolean).join(' · ').slice(0, 160) || null,
        ref_type: 'bank_tx',
        ref_id: b.id,
        // dołączona ręcznie: „Nie licz” usuwa ten wpis zamiast dodawać wyłączenie
        entry_id: manual && kind !== 'withdrawal' && kind !== 'deposit' ? included.get(b.id) : undefined,
      })
    } else if (kind === 'maybe') {
      suggestions.push({
        id: b.id,
        date,
        amount: round2(amount),
        title: b.title ?? null,
        counterparty: b.counterparty_name ?? null,
      })
    }
  }
  suggestions.sort((a, b) => b.date.localeCompare(a.date))

  const ledger = buildLedger(moves, entries, { opening: CASH_T.opening, in: CASH_T.manualIn, out: CASH_T.manualOut })
  return { ...ledger, currency: CASH_CURRENCY, suggestions: suggestions.slice(0, 50), otherCurrency }
}

export interface CashHistoryItem {
  id: string
  kind: CashEntry['kind']
  entry_date: string
  amount: number
  description: string | null
  /** nazwa pozycji, której dotyczy „Nie licz” / „Licz do kasy” */
  ref_label: string | null
  created_at: string
  created_by_name: string | null
  deleted_at: string | null
  deleted_by_name: string | null
}

/**
 * Historia kasy: każdy wpis użytkownika (także usunięty i zastąpiony) z tym, kto i kiedy go dodał lub usunął.
 * Wpisy nigdy nie są kasowane z bazy — usunięcie ustawia deleted_at / deleted_by.
 */
export async function loadHistory(companyId: string, moves: CashMove[]): Promise<CashHistoryItem[]> {
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from('company_cash_entries')
    .select(
      'id, kind, entry_date, amount, description, ref_type, ref_id, created_at, created_by, deleted_at, deleted_by',
    )
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) return []
  const rows = (data ?? []) as Row[]
  const ids = [...new Set(rows.flatMap(r => [r.created_by, r.deleted_by]).filter(Boolean))] as string[]
  const names = new Map<string, string>()
  if (ids.length) {
    const { data: users } = await db.from('users').select('id, name, email').in('id', ids)
    for (const u of (users ?? []) as Row[]) names.set(u.id, u.name || u.email || '')
  }
  const labels = new Map(moves.filter(m => m.ref_type && m.ref_id).map(m => [`${m.ref_type}:${m.ref_id}`, m.label]))
  return rows.map(r => ({
    id: r.id,
    kind: r.kind,
    entry_date: r.entry_date,
    amount: Number(r.amount ?? 0),
    description: r.description ?? null,
    ref_label: r.ref_type && r.ref_id ? (labels.get(`${r.ref_type}:${r.ref_id}`) ?? null) : null,
    created_at: r.created_at,
    created_by_name: r.created_by ? (names.get(r.created_by) ?? null) : null,
    deleted_at: r.deleted_at ?? null,
    deleted_by_name: r.deleted_by ? (names.get(r.deleted_by) ?? null) : null,
  }))
}

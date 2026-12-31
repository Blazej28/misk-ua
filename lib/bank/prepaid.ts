import { UA_CURRENCY, sameUaSupplier, uaSupplierCode } from '@/lib/country/ua'
import { readChecked, readLogged } from '@/lib/supabase/checked'
import { safeErrorText } from '@/lib/security/safe-error'
import type { BankVisibility } from '@/lib/bank/accountant-visibility'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAll, allRows } from '@/lib/supabase/fetch-all'
import { txRpc } from '@/lib/supabase/tx-rpc'
import { addPaid, undoPurchaseMatch } from './purchase'
import type { BankTx } from './matching'
import {
  accountForTx,
  allocatePrepaid,
  closedAtStart,
  nameMatches,
  supplierForTopUp,
  type PrepaidAccount,
  AUTO_NOTE,
} from './prepaid-core'
import { round2 } from '@/lib/utils'
import { todayInCountry } from '@/lib/today'

export * from './prepaid-core'

/**
 * Konta przedpłatowe u dostawców (migracja 161):
 *  - zasilenie = wydatek z wyciągu z bank_transactions.prepaid_account_id (status 'matched'),
 *  - faktura rozliczona z przedpłaty = wiersz purchase_invoice_payments (source 'prepaid') powiązany z zasileniem,
 *  - saldo = suma zasileń − suma rozliczonych faktur (matched_amount zasileń).
 * W księgach zasilenie to zapłata dostawcy (Wn 202), a faktura rozlicza się z tą zapłatą.
 */

const ACC_BASE = 'id, company_id, seller_nip, seller_name, counterparty_account, title_hint, auto_settle, active'
// start_date („Liczymy od”) – migracja PL 241; bez niej działa jak dawniej (od pierwszego zasilenia)
const ACC_COLS = `${ACC_BASE}, start_date, note`
const noStartCol = (msg: string | undefined) => !!msg && /start_date/.test(msg)
const TX_COLS =
  'id, company_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, status, matched_amount'

const isMissing = (msg: string | undefined) =>
  !!msg && /supplier_prepaid_accounts|prepaid_account_id|does not exist|schema cache/i.test(msg)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toAccount = (r: any): PrepaidAccount => ({
  id: r.id,
  company_id: r.company_id,
  seller_nip: r.seller_nip ?? null,
  seller_name: r.seller_name ?? '',
  counterparty_account: r.counterparty_account ?? null,
  title_hint: r.title_hint ?? null,
  auto_settle: r.auto_settle !== false,
  active: r.active !== false,
  start_date: r.start_date ?? null,
  note: r.note ?? null,
})

/** Konta przedpłatowe firmy (pusta lista, gdy baza jest bez migracji 161). */
export async function prepaidAccounts(companyId: string): Promise<PrepaidAccount[]> {
  const q = (cols: string) =>
    createServiceRoleClient()
      .from('supplier_prepaid_accounts')
      .select(cols)
      .eq('company_id', companyId)
      .order('seller_name')
  let { data, error } = await q(ACC_COLS)
  if (error && noStartCol(error.message)) ({ data, error } = await q(ACC_BASE))
  if (error) {
    if (isMissing(error.message)) return []
    throw new Error(error.message)
  }
  return (data ?? []).map(toAccount)
}

export async function prepaidAccount(companyId: string, id: string): Promise<PrepaidAccount | null> {
  const q = (cols: string) =>
    createServiceRoleClient()
      .from('supplier_prepaid_accounts')
      .select(cols)
      .eq('id', id)
      .eq('company_id', companyId)
      .maybeSingle()
  let { data, error } = await q(ACC_COLS)
  if (error && noStartCol(error.message)) ({ data } = await readChecked(q(ACC_BASE)))
  return data ? toAccount(data) : null
}

type Rows = { data: Record<string, unknown>[] | null; error: { message: string; code?: string } | null }
const asRows = (q: PromiseLike<unknown>) => q as PromiseLike<Rows>

const normTx = (r: Record<string, unknown>): BankTx => ({
  ...(r as unknown as BankTx),
  amount: Number(r.amount),
  matched_amount: Number(r.matched_amount ?? 0),
})

/** Zasilenia konta (wydatki z wyciągu), od najstarszego. */
async function topUps(accountId: string): Promise<BankTx[]> {
  // Wszystkie strony: przy ponad 1000 zasileniach saldo liczyło się z części (audyt A-09)
  const data = await fetchAll<Record<string, unknown>>((from, to) =>
    asRows(
      createServiceRoleClient()
        .from('bank_transactions')
        .select(TX_COLS)
        .eq('prepaid_account_id', accountId)
        .lt('amount', 0)
        .neq('status', 'ignored')
        .order('booking_date', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    ),
  )
  return data.map(normTx)
}

export interface PrepaidSummary extends PrepaidAccount {
  currency: string
  topped_up: number
  settled: number
  balance: number
  top_ups: { id: string; booking_date: string; amount: number; used: number; title: string | null }[]
  invoices: {
    invoice_id: string
    number: string | null
    issue_date: string | null
    amount: number
    gross: number
    tx_id: string | null
  }[]
  /** faktury zamknięte przy starcie przedpłat (wystawione przed „Liczymy od”) */
  closed_at_start: { count: number; amount: number }
  /** faktury od tego dostawcy jeszcze nieopłacone, mimo salda (np. sprzed pierwszego zasilenia) */
  open_invoices: { id: string; number: string | null; issue_date: string | null; remaining: number }[]
}

/**
 * Saldo, zasilenia i rozliczone faktury każdego konta przedpłatowego firmy.
 * `vis`: zasilenia z rachunku ukrytego przed księgową liczą się do salda, ale nie ma ich na liście.
 */
export async function prepaidSummaries(companyId: string, vis?: BankVisibility): Promise<PrepaidSummary[]> {
  const accounts = await prepaidAccounts(companyId)
  if (!accounts.length) return []
  const supabase = createServiceRoleClient()
  const { data: txRows } = await readChecked(
    allRows(
      supabase
        .from('bank_transactions')
        .select(`${TX_COLS}, prepaid_account_id, bank_account_id`)
        .eq('company_id', companyId)
        .in(
          'prepaid_account_id',
          accounts.map(a => a.id),
        )
        .lt('amount', 0)
        .neq('status', 'ignored')
        .order('booking_date', { ascending: true }),
    ),
  )
  const hidden = new Set(
    (txRows ?? []).filter(r => vis && !vis.sees(r.bank_account_id as string | null)).map(r => r.id),
  )
  const txs = (txRows ?? []).map(r => ({ ...normTx(r), prepaid_account_id: r.prepaid_account_id as string }))
  const txIds = txs.map(t => t.id)
  const links: { bank_transaction_id: string; ksef_invoice_id: string; amount: number }[] = []
  for (let i = 0; i < txIds.length; i += 300) {
    const { data } = await readChecked(
      allRows(
        supabase
          .from('purchase_invoice_payments')
          .select('bank_transaction_id, ksef_invoice_id, amount')
          .in('bank_transaction_id', txIds.slice(i, i + 300))
          .eq('company_id', companyId),
      ),
    )
    for (const l of data ?? [])
      links.push({
        bank_transaction_id: l.bank_transaction_id as string,
        ksef_invoice_id: l.ksef_invoice_id as string,
        amount: Number(l.amount),
      })
  }
  const invIds = [...new Set(links.map(l => l.ksef_invoice_id))]
  const invBy = new Map<string, { number: string | null; issue_date: string | null; gross: number }>()
  for (let i = 0; i < invIds.length; i += 300) {
    const { data } = await readChecked(
      supabase
        .from('ksef_imported_invoices')
        .select('id, invoice_number, issue_date, gross_amount')
        .in('id', invIds.slice(i, i + 300)),
    )
    for (const d of data ?? [])
      invBy.set(d.id as string, {
        number: (d.invoice_number as string) ?? null,
        issue_date: (d.issue_date as string) ?? null,
        gross: Number(d.gross_amount ?? 0),
      })
  }
  const out: PrepaidSummary[] = []
  for (const a of accounts) {
    // Zasilenia sprzed „Liczymy od” nie liczą się do salda (start od zera)
    const mine = txs.filter(t => t.prepaid_account_id === a.id && (!a.start_date || t.booking_date >= a.start_date))
    const ids = new Set(mine.map(t => t.id))
    const myLinks = links.filter(l => ids.has(l.bank_transaction_id))
    const topped = round2(mine.reduce((s, t) => s + Math.abs(t.amount), 0))
    const settled = round2(myLinks.reduce((s, l) => s + l.amount, 0))
    const open = await openSellerInvoices(a).catch(() => [])
    const closed = await startClosures(a).catch(() => [])
    out.push({
      ...a,
      closed_at_start: { count: closed.length, amount: round2(closed.reduce((s, c) => s + c.amount, 0)) },
      currency: mine[0]?.currency || UA_CURRENCY,
      topped_up: topped,
      settled,
      balance: round2(topped - settled),
      top_ups: mine
        .filter(t => !hidden.has(t.id))
        .map(t => ({
          id: t.id,
          booking_date: t.booking_date,
          amount: Math.abs(t.amount),
          used: round2(myLinks.filter(l => l.bank_transaction_id === t.id).reduce((s, l) => s + l.amount, 0)),
          title: t.title,
        })),
      invoices: myLinks
        .map(l => ({
          invoice_id: l.ksef_invoice_id,
          tx_id: l.bank_transaction_id,
          amount: l.amount,
          ...(invBy.get(l.ksef_invoice_id) ?? { number: null, issue_date: null, gross: 0 }),
        }))
        .sort((x, y) => (y.issue_date ?? '').localeCompare(x.issue_date ?? '')),
      open_invoices: open.map(o => ({ id: o.id, number: o.number, issue_date: o.issue_date, remaining: o.remaining })),
    })
  }
  return out
}

interface SellerInvoice {
  id: string
  number: string | null
  issue_date: string | null
  currency: string
  remaining: number
  payment_method: string | null
}

/** Nieopłacone faktury zakupowe od dostawcy konta (po NIP, a bez NIP po nazwie). */
async function openSellerInvoices(account: PrepaidAccount): Promise<SellerInvoice[]> {
  const data = await fetchAll<Record<string, unknown>>((from, to) =>
    asRows(
      createServiceRoleClient()
        .from('ksef_imported_invoices')
        .select(
          'id, invoice_number, issue_date, currency, gross_amount, paid_amount, payment_method, seller_name, seller_nip',
        )
        .eq('company_id', account.company_id)
        .eq('subject_type', 'Subject2')
        .in('payment_status', ['unpaid', 'partial'])
        .not('review_status', 'in', '(rejected,hidden)')
        .gt('gross_amount', 0)
        .order('issue_date', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    ),
  )
  // Kod dostawcy bywa zapisany na fakturze ze spacjami albo jako ІПН ПДВ – porównujemy same cyfry
  const code = uaSupplierCode(account.seller_nip)
  return data
    .filter(r =>
      code ? sameUaSupplier(r.seller_nip as string, code) : nameMatches(account.seller_name, r.seller_name as string),
    )
    .map(r => ({
      id: r.id as string,
      number: (r.invoice_number as string) ?? null,
      issue_date: (r.issue_date as string) ?? null,
      currency: (r.currency as string) || UA_CURRENCY,
      remaining: round2(Math.max(0, Number(r.gross_amount ?? 0) - Number(r.paid_amount ?? 0))),
      payment_method: (r.payment_method as string) ?? null,
    }))
}

const START_NOTE = 'Закрито під час старту передоплати'

/** Faktury dostawcy (wszystkie, z kwotą), do zamykania i cofania rozliczeń przy zmianie „Liczymy od”. */
async function sellerInvoiceIds(account: PrepaidAccount): Promise<string[]> {
  const code = uaSupplierCode(account.seller_nip)
  const data = await fetchAll<Record<string, unknown>>((from, to) => {
    const q = createServiceRoleClient()
      .from('ksef_imported_invoices')
      .select('id, seller_name, seller_nip')
      .eq('company_id', account.company_id)
      .eq('subject_type', 'Subject2')
    return asRows(q.order('id').range(from, to))
  })
  return data
    .filter(r =>
      code ? sameUaSupplier(r.seller_nip as string, code) : nameMatches(account.seller_name, r.seller_name as string),
    )
    .map(r => r.id as string)
}

/** Rozliczenia „zamknięte przy starcie” (bez operacji z wyciągu) faktur tego dostawcy. */
async function startClosures(
  account: PrepaidAccount,
): Promise<{ id: string; ksef_invoice_id: string; amount: number }[]> {
  if (!account.start_date) return []
  const ids = await sellerInvoiceIds(account)
  const out: { id: string; ksef_invoice_id: string; amount: number }[] = []
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await readChecked(
      allRows(
        createServiceRoleClient()
          .from('purchase_invoice_payments')
          .select('id, ksef_invoice_id, amount, note')
          .in('ksef_invoice_id', ids.slice(i, i + 300))
          .eq('source', 'prepaid')
          .is('bank_transaction_id', null),
      ),
    )
    for (const r of data ?? [])
      if (String(r.note ?? '').startsWith(START_NOTE))
        out.push({ id: r.id as string, ksef_invoice_id: r.ksef_invoice_id as string, amount: Number(r.amount) })
  }
  return out
}

/**
 * Zapisuje rozliczenia w jednej transakcji: wpłata, kwota na fakturze i wykorzystanie zasilenia razem. Baza pomija
 * pozycje, które w międzyczasie przestały się mieścić. null = baza bez migracji 540 (wołający robi to krok po kroku).
 */
async function settleParts(
  account: PrepaidAccount,
  parts: { tx: string | null; invoice: string; amount: number; date: string; note: string }[],
  userId: string | null,
) {
  if (!parts.length) return { settled: 0, amount: 0 }
  const saved = await txRpc<{ invoices: number; amount: number }>('misk_prepaid_settle', {
    p_account: account.id,
    p_company: account.company_id,
    p_parts: parts,
    p_user: userId,
  })
  if (saved.missing) return null
  if (saved.error) throw new Error(saved.error.message)
  return { settled: Number(saved.data.invoices), amount: round2(Number(saved.data.amount)) }
}

/**
 * Faktury wystawione przed „Liczymy od” zamyka jako rozliczone wcześniej (stare zasilenia, liczniki, okres przed MiSK),
 * żeby nie wisiały jako „do zapłaty” z terminem. Pomija faktury, przy których użytkownik cofnął rozliczenie („user”).
 */
async function closeBeforeStart(account: PrepaidAccount, open: SellerInvoice[], userId: string | null) {
  const supabase = createServiceRoleClient()
  const old = closedAtStart(
    open.filter(i => i.payment_method !== 'user'),
    account.start_date,
  )
  const note = `${START_NOTE} у ${account.seller_name} від ${account.start_date} (розраховано раніше)`.slice(0, 500)
  const saved = await settleParts(
    account,
    old.map(i => ({
      tx: null,
      invoice: i.id,
      amount: i.remaining,
      date: i.issue_date ?? account.start_date!,
      note,
    })),
    userId,
  )
  if (saved) return saved
  for (const inv of old) {
    const date = inv.issue_date ?? account.start_date!
    const { error } = await supabase.from('purchase_invoice_payments').insert({
      company_id: account.company_id,
      ksef_invoice_id: inv.id,
      bank_transaction_id: null,
      amount: inv.remaining,
      payment_date: date,
      split_payment: false,
      source: 'prepaid',
      note: `${START_NOTE} у ${account.seller_name} з ${account.start_date} (оплачено раніше)`.slice(0, 500),
      created_by: userId,
    })
    if (error) throw new Error(error.message)
    await addPaid(inv.id, inv.remaining, date)
  }
  if (old.length)
    await supabase
      .from('ksef_imported_invoices')
      .update({ payment_method: 'prepaid' })
      .in(
        'id',
        old.map(i => i.id),
      )
      .eq('payment_status', 'paid')
      .is('payment_method', null)
  return { settled: old.length, amount: round2(old.reduce((s, i) => s + i.remaining, 0)) }
}

/**
 * Rozlicza nieopłacone faktury dostawcy z wolnego salda zasileń (najstarsze najpierw).
 * Pomija faktury sprzed pierwszego zasilenia i te, które użytkownik oznaczył ręcznie („user”),
 * chyba że wskazano konkretną fakturę (przycisk „Rozlicz z przedpłaty” na stronie faktury).
 */
export async function settlePrepaidAccount(
  account: PrepaidAccount,
  opts: { invoiceId?: string; userId?: string | null } = {},
) {
  return withPrepaidLock(account.id, () => settleUnlocked(account, opts))
}

/** Zajęcie konta przedpłatowego starsze niż tyle uznajemy za przerwane. */
const PREPAID_LOCK_STALE_MS = 5 * 60_000

/** Rozliczanie konta już trwa (inne wywołanie) – nic nie zapisujemy, policzy się przy następnej okazji. */
export class PrepaidBusyError extends Error {
  constructor() {
    super('Розрахунок передоплат цього постачальника саме триває – спробуйте за хвилину.')
  }
}

/**
 * Jedno rozliczanie konta naraz (audyt architektury 20.12.2026 A-04): plan liczony z odczytanych sald, więc dwa
 * równoległe przebiegi zapisałyby tę samą zapłatę dwa razy. Zajęcie warunkowym UPDATE na settling_at.
 */
async function withPrepaidLock<T>(accountId: string, fn: () => Promise<T>): Promise<T> {
  const supabase = createServiceRoleClient()
  const at = new Date().toISOString()
  const { data, error } = await supabase
    .from('supplier_prepaid_accounts')
    .update({ settling_at: at })
    .eq('id', accountId)
    .or(`settling_at.is.null,settling_at.lt.${new Date(Date.now() - PREPAID_LOCK_STALE_MS).toISOString()}`)
    .select('id')
  // Baza bez migracji 467: rozliczamy jak dotąd
  if (error && /settling_at|schema cache/.test(error.message)) return fn()
  if (error) throw new Error(error.message)
  if (!data?.length) throw new PrepaidBusyError()
  try {
    return await fn()
  } finally {
    await supabase
      .from('supplier_prepaid_accounts')
      .update({ settling_at: null })
      .eq('id', accountId)
      .eq('settling_at', at)
  }
}

async function settleUnlocked(account: PrepaidAccount, opts: { invoiceId?: string; userId?: string | null } = {}) {
  const supabase = createServiceRoleClient()
  let open = await openSellerInvoices(account)
  // „Liczymy od”: starsze faktury zamykamy, starsze zasilenia nie liczą się do salda
  const closed =
    !opts.invoiceId && account.start_date
      ? await closeBeforeStart(account, open, opts.userId ?? null)
      : { settled: 0, amount: 0 }
  if (closed.settled) open = await openSellerInvoices(account)
  const txs = (await topUps(account.id)).filter(t => !account.start_date || t.booking_date >= account.start_date)
  if (!txs.length) return closed
  const currency = txs[0].currency || UA_CURRENCY
  let invoices = open.filter(i => i.currency === currency)
  if (opts.invoiceId) invoices = invoices.filter(i => i.id === opts.invoiceId)
  else invoices = invoices.filter(i => i.payment_method !== 'user')
  const since = opts.invoiceId ? null : account.start_date || txs[0].booking_date
  const plan = allocatePrepaid(
    txs
      .filter(t => (t.currency || UA_CURRENCY) === currency)
      .map(t => ({ id: t.id, booking_date: t.booking_date, free: round2(Math.abs(t.amount) - t.matched_amount) })),
    invoices.map(i => ({ id: i.id, issue_date: i.issue_date, remaining: i.remaining })),
    since,
  )
  if (!plan.length) return closed
  const txBy = new Map(txs.map(t => [t.id, t]))
  const invBy = new Map(invoices.map(i => [i.id, i]))
  const today = todayInCountry()
  const parts = plan.map(p => {
    const tx = txBy.get(p.tx_id)!
    return {
      tx: p.tx_id,
      invoice: p.invoice_id,
      amount: p.amount,
      // Data rozliczenia: wystawienie faktury (kompensata z przedpłatą), ale nie wcześniej niż zasilenie
      date: [invBy.get(p.invoice_id)!.issue_date ?? today, tx.booking_date].sort()[1],
      note: `Зараховано з передоплати у ${account.seller_name} (поповнення від ${tx.booking_date})`.slice(0, 500),
    }
  })
  const saved = await settleParts(account, parts, opts.userId ?? null)
  if (saved) return { settled: saved.settled + closed.settled, amount: round2(saved.amount + closed.amount) }
  for (const p of parts) {
    const tx = txBy.get(p.tx)!
    const { error } = await supabase.from('purchase_invoice_payments').insert({
      company_id: account.company_id,
      ksef_invoice_id: p.invoice,
      bank_transaction_id: p.tx,
      amount: p.amount,
      payment_date: p.date,
      split_payment: false,
      source: 'prepaid',
      note: p.note,
      created_by: opts.userId ?? null,
    })
    if (error) throw new Error(error.message)
    await addPaid(p.invoice, p.amount, p.date)
    tx.matched_amount = round2(tx.matched_amount + p.amount)
    await supabase.from('bank_transactions').update({ matched_amount: tx.matched_amount }).eq('id', tx.id)
  }
  // Sposób zapłaty „z przedpłaty” na fakturach rozliczonych w całości (lista faktur pokazuje go pod statusem)
  const ids = [...new Set(plan.map(p => p.invoice_id))]
  await supabase
    .from('ksef_imported_invoices')
    .update({ payment_method: 'prepaid' })
    .in('id', ids)
    .eq('payment_status', 'paid')
    .is('payment_method', null)
  return {
    settled: ids.length + closed.settled,
    amount: round2(plan.reduce((s, p) => s + p.amount, 0) + closed.amount),
  }
}

/**
 * „Zacznij od tej daty”: cofa wszystkie rozliczenia faktur z przedpłaty tego dostawcy (z zasileń i zamknięte przy starcie),
 * zapisuje nową datę „Liczymy od” i liczy od nowa: starsze faktury zamknięte, saldo od zera z zasileń od tej daty.
 */
export async function restartPrepaid(account: PrepaidAccount, startDate: string | null, userId: string | null) {
  return withPrepaidLock(account.id, () => restartUnlocked(account, startDate, userId))
}

async function restartUnlocked(account: PrepaidAccount, startDate: string | null, userId: string | null) {
  const supabase = createServiceRoleClient()
  const ids = await sellerInvoiceIds(account)
  const saved = await txRpc<number>('misk_prepaid_restart', {
    p_account: account.id,
    p_company: account.company_id,
    p_invoices: ids,
    p_start: startDate,
  })
  if (saved.error) throw new Error(saved.error.message)
  if (!saved.missing) return settleUnlocked({ ...account, start_date: startDate }, { userId })
  // Baza bez migracji 540: krok po kroku
  for (let i = 0; i < ids.length; i += 300) {
    // Usunięcie zwraca usunięte wiersze: kwotę faktury zmniejszamy tylko o to, co naprawdę zniknęło
    const { data, error } = await supabase
      .from('purchase_invoice_payments')
      .delete()
      .in('ksef_invoice_id', ids.slice(i, i + 300))
      .eq('source', 'prepaid')
      .select('id, ksef_invoice_id, amount')
    if (error) throw new Error(error.message)
    for (const p of data ?? []) await addPaid(p.ksef_invoice_id as string, -Number(p.amount), null)
  }
  // Sposób zapłaty „z przedpłaty” wraca do pustego (także „user” – nowy start liczy wszystko od nowa)
  for (let i = 0; i < ids.length; i += 300) {
    await supabase
      .from('ksef_imported_invoices')
      .update({ payment_method: null })
      .in('id', ids.slice(i, i + 300))
      .in('payment_method', ['prepaid', 'user'])
      .neq('payment_status', 'paid')
  }
  await supabase.from('bank_transactions').update({ matched_amount: 0 }).eq('prepaid_account_id', account.id)
  const { error } = await supabase
    .from('supplier_prepaid_accounts')
    .update({ start_date: startDate, updated_at: new Date().toISOString() })
    .eq('id', account.id)
  if (error) throw new Error(error.message)
  return settleUnlocked({ ...account, start_date: startDate }, { userId })
}

/** Rozlicza faktury wszystkich aktywnych kont przedpłatowych firmy (automatyczne rozliczanie włączone). */
export async function settleCompanyPrepaid(companyId: string, userId: string | null = null) {
  const accounts = (await prepaidAccounts(companyId)).filter(a => a.active && a.auto_settle)
  let settled = 0
  let amount = 0
  for (const a of accounts) {
    // Konto rozliczane właśnie przez inne wywołanie – pomijamy, ono je dokończy
    const r = await settlePrepaidAccount(a, { userId }).catch(e => {
      if (e instanceof PrepaidBusyError) return { settled: 0, amount: 0 }
      throw e
    })
    settled += r.settled
    amount = round2(amount + r.amount)
  }
  return { settled, amount }
}

/** Codzienny przegląd: wszystkie firmy, które mają konta przedpłatowe. */
export async function settleAllPrepaid(deadline = Date.now() + 15_000) {
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('supplier_prepaid_accounts')
      .select('company_id')
      .eq('active', true)
      .eq('auto_settle', true),
  )
  if (error)
    return isMissing(error.message)
      ? { companies: 0, settled: 0, skipped: 'brak migracji 161' }
      : { companies: 0, settled: 0, error: safeErrorText(error.message) }
  const ids = [...new Set((data ?? []).map(r => r.company_id as string))]
  let settled = 0
  let failed = 0
  for (const id of ids) {
    if (Date.now() > deadline) break
    try {
      settled += (await settleCompanyPrepaid(id)).settled
    } catch (e) {
      failed++
      console.error('[prepaid] codzienne rozliczenie firmy:', id, safeErrorText(e))
    }
  }
  return { companies: ids.length, settled, failed }
}

/**
 * Nowa faktura zakupowa: gdy dostawca ma konto przedpłatowe, rozlicz ją z salda.
 * Zwraca true, gdy dostawca ma aktywne konto (wtedy faktury nie oznaczamy jako zapłaconej kartą/gotówką).
 */
export async function settleInvoiceFromPrepaid(invoiceId: string): Promise<boolean> {
  const supabase = createServiceRoleClient()
  const { data: inv } = await readLogged(
    supabase
      .from('ksef_imported_invoices')
      .select('id, company_id, subject_type, seller_nip, seller_name')
      .eq('id', invoiceId)
      .maybeSingle(),
  )
  if (!inv || inv.subject_type !== 'Subject2') return false
  const accounts = (await prepaidAccounts(inv.company_id as string)).filter(a => a.active)
  if (!accounts.length) return false
  const code = uaSupplierCode(inv.seller_nip as string)
  const account =
    accounts.find(a => !!code && sameUaSupplier(a.seller_nip, code)) ??
    accounts.find(a => !a.seller_nip && nameMatches(a.seller_name, inv.seller_name as string))
  if (!account) return false
  if (account.auto_settle)
    await settlePrepaidAccount(account).catch(e => {
      // Trwające rozliczanie tego konta albo codzienny przegląd rozliczy fakturę
      if (!(e instanceof PrepaidBusyError)) throw e
    })
  return true
}

export class TxTakenError extends Error {
  constructor() {
    super('Цю операцію щойно хтось розрахував – оновіть сторінку')
  }
}

/** Oznacza wydatek jako zasilenie konta przedpłatowego i od razu rozlicza z niego czekające faktury. */
export async function markTopUp(tx: BankTx, account: PrepaidAccount, userId: string | null, settle = true) {
  if (tx.amount >= 0) throw new Error('Поповненням передоплати може бути лише витрата')
  if (tx.matched_amount > 0.005) throw new Error('Спочатку скасуйте зіставлення з рахунком')
  const supabase = createServiceRoleClient()
  // Warunek na status z chwili odczytu: przelew rozliczony w międzyczasie z fakturą albo podatkiem zostaje przy nich
  const { data: marked, error } = await supabase
    .from('bank_transactions')
    .update({ prepaid_account_id: account.id, status: 'matched', matched_amount: 0 })
    .eq('id', tx.id)
    .eq('company_id', account.company_id)
    .eq('status', tx.status)
    .select('id')
  if (error) throw new Error(error.message)
  if (!marked?.length) throw new TxTakenError()
  // Zapamiętaj rachunek odbiorcy, żeby kolejne zasilenia rozpoznać automatycznie
  if (
    !account.counterparty_account &&
    tx.counterparty_account &&
    tx.counterparty_account.replace(/\D/g, '').length >= 10
  ) {
    await supabase
      .from('supplier_prepaid_accounts')
      .update({ counterparty_account: tx.counterparty_account, updated_at: new Date().toISOString() })
      .eq('id', account.id)
  }
  // Ręcznie wskazane zasilenie starsze niż „Liczymy od” przesuwa start wstecz (liczymy od nowa od tego zasilenia)
  if (settle && account.start_date && tx.booking_date < account.start_date)
    return restartPrepaid(account, tx.booking_date, userId)
  return settle ? settlePrepaidAccount(account, { userId }) : { settled: 0, amount: 0 }
}

/** Odpina zasilenie od konta. Rozliczone w międzyczasie inaczej (np. z fakturą) zostaje bez zmian: TxTakenError. */
async function releaseTopUp(tx: BankTx, accountId: string) {
  const done = await txRpc<boolean>('misk_prepaid_unmark', {
    p_tx: tx.id,
    p_company: tx.company_id,
    p_account: accountId,
  })
  if (done.error) throw new Error(done.error.message)
  if (!done.missing) {
    if (!done.data) throw new TxTakenError()
    return
  }
  // Baza bez migracji 540: najpierw warunkowe odpięcie od konta (status zostaje „rozliczona”, więc nikt jej nie zajmie)
  const { data: released, error } = await createServiceRoleClient()
    .from('bank_transactions')
    .update({ prepaid_account_id: null })
    .eq('id', tx.id)
    .eq('prepaid_account_id', accountId)
    .select('id')
  if (error) throw new Error(error.message)
  if (!released?.length) throw new TxTakenError()
  try {
    // Cofnięcie faktur samo wraca operację do nierozliczonych; bez faktur robi to ten zapis
    if (await undoPurchaseMatch(tx)) return
  } catch (e) {
    await createServiceRoleClient()
      .from('bank_transactions')
      .update({ prepaid_account_id: accountId })
      .eq('id', tx.id)
      .is('prepaid_account_id', null)
      .eq('status', 'matched')
    throw e
  }
  const { error: freeError } = await createServiceRoleClient()
    .from('bank_transactions')
    .update({ status: 'new', matched_amount: 0 })
    .eq('id', tx.id)
    .eq('status', 'matched')
  if (freeError) throw new Error(freeError.message)
}

/** „To nie przedpłata”: cofa rozliczenia faktur z tego zasilenia i wraca operację do rozliczenia. */
export async function unmarkTopUp(tx: BankTx & { prepaid_account_id?: string | null }) {
  if (tx.prepaid_account_id) await releaseTopUp(tx, tx.prepaid_account_id)
  // Faktury, które schodziły z tego zasilenia, mogą zejść z innych zasileń tego konta
  if (tx.prepaid_account_id) {
    const acc = await prepaidAccount(tx.company_id, tx.prepaid_account_id)
    if (acc?.active && acc.auto_settle) await settlePrepaidAccount(acc).catch(() => null)
  }
}

/** Cofa rozliczenie jednej faktury z przedpłaty; automat już jej nie rozliczy (payment_method 'user'). */
export async function unsettleInvoice(companyId: string, paymentId: string) {
  const done = await txRpc<boolean>('misk_prepaid_unsettle', { p_payment: paymentId, p_company: companyId })
  if (done.error) throw new Error(done.error.message)
  if (!done.missing) {
    if (!done.data) throw new Error('Зарахування з передоплати не знайдено')
    return
  }
  const supabase = createServiceRoleClient()
  // Usunięcie z warunkiem i zwrotem wiersza: podwójne kliknięcie „Cofnij” nie odejmuje zapłaty drugi raz (AR1-N05)
  const { data: p, error } = await supabase
    .from('purchase_invoice_payments')
    .delete()
    .eq('id', paymentId)
    .eq('company_id', companyId)
    .eq('source', 'prepaid')
    .select('id, ksef_invoice_id, bank_transaction_id, amount')
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!p) throw new Error('Зарахування з передоплати не знайдено')
  await addPaid(p.ksef_invoice_id as string, -Number(p.amount), null)
  await supabase.from('ksef_imported_invoices').update({ payment_method: 'user' }).eq('id', p.ksef_invoice_id)
  if (p.bank_transaction_id) {
    const { data: t } = await readLogged(
      supabase.from('bank_transactions').select('matched_amount').eq('id', p.bank_transaction_id).maybeSingle(),
    )
    if (t)
      await supabase
        .from('bank_transactions')
        .update({ matched_amount: round2(Math.max(0, Number(t.matched_amount ?? 0) - Number(p.amount))) })
        .eq('id', p.bank_transaction_id)
  }
}

/**
 * Import wyciągu / „Dopasuj ponownie”: wydatki bez faktury, które trafiają na konto przedpłatowe
 * (ten sam rachunek, NIP, słowo z tytułu albo nazwa dostawcy), oznacza jako zasilenia. Zmienia obiekty tx.
 */
export async function detectTopUps(companyId: string, txs: BankTx[], userId: string | null): Promise<Set<string>> {
  const found = new Set<string>()
  const out = txs.filter(t => t.amount < 0 && t.status === 'new' && t.matched_amount < 0.005)
  if (!out.length) return found
  const all = await prepaidAccounts(companyId)
  const accounts = all.filter(a => a.active)
  let sellers: { seller_name: string | null; seller_nip: string | null }[] | null = null
  for (const tx of [...out].sort((a, b) => a.booking_date.localeCompare(b.booking_date))) {
    let hit = accountForTx(tx, accounts)
    if (!hit) {
      // Dostawca przedpłatowy rozpoznany sam: tytuł jak zasilenie + odbiorca to dostawca z faktur zakupowych
      sellers ??= await purchaseSellers(companyId)
      const s = supplierForTopUp(tx, sellers)
      if (!s) continue
      // Konto wyłączone przez użytkownika – nie zakładamy drugi raz
      if (all.some(a => a.seller_nip === s.seller_nip)) continue
      const created = await autoCreateAccount(companyId, s, tx, userId)
      if (!created) continue
      all.push(created)
      accounts.push(created)
      hit = { account: created, reason: 'nazwa dostawcy' }
    }
    try {
      await markTopUp(tx, hit.account, userId, false)
    } catch (e) {
      // Rozliczona w międzyczasie z fakturą albo podatkiem – reszta wyciągu idzie dalej
      if (e instanceof TxTakenError) continue
      throw e
    }
    tx.status = 'matched'
    found.add(tx.id)
  }
  return found
}

/** Dostawcy z faktur zakupowych firmy (po NIP), do rozpoznania dostawcy przedpłatowego. */
export async function purchaseSellers(companyId: string) {
  const { data } = await readChecked(
    allRows(
      createServiceRoleClient()
        .from('ksef_imported_invoices')
        .select('seller_name, seller_nip')
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject2')
        .not('seller_nip', 'is', null)
        .order('issue_date', { ascending: false }),
    ),
  )
  const seen = new Map<string, { seller_name: string | null; seller_nip: string | null; n: number }>()
  for (const r of data ?? []) {
    const nip = uaSupplierCode(r.seller_nip as string)
    if (!!!nip) continue
    const prev = seen.get(nip)
    if (prev) prev.n++
    else seen.set(nip, { seller_name: (r.seller_name as string) ?? null, seller_nip: nip, n: 1 })
  }
  return withoutMiskCompanies([...seen.values()].filter(x => x.n >= 2))
}

/**
 * Bez firm, które same są w MiSK (np. własna JDG właściciela): przelew „zasilenie” do nich to zwykle pożyczka albo
 * przelew w grupie, nie przedpłata u dostawcy. Prawdziwy dostawca przedpłatowy ma też co najmniej 2 faktury.
 */
async function withoutMiskCompanies<T extends { seller_nip: string | null }>(sellers: T[]): Promise<T[]> {
  const nips = sellers.map(s => s.seller_nip).filter((n): n is string => !!n)
  if (!nips.length) return sellers
  const { data } = await readChecked(createServiceRoleClient().from('companies').select('nip').in('nip', nips))
  const own = new Set((data ?? []).map(r => String(r.nip ?? '')))
  return sellers.filter(s => !own.has(s.seller_nip ?? ''))
}

/** Zakłada konto przedpłatowe rozpoznane z wyciągu; „Liczymy od” = dzień pierwszego zasilenia. */
async function autoCreateAccount(
  companyId: string,
  s: { seller_name: string | null; seller_nip: string | null },
  tx: BankTx,
  userId: string | null,
): Promise<PrepaidAccount | null> {
  const supabase = createServiceRoleClient()
  const row: Record<string, unknown> = {
    company_id: companyId,
    seller_name: (s.seller_name ?? tx.counterparty_name ?? 'Постачальник').slice(0, 300),
    seller_nip: s.seller_nip,
    counterparty_account:
      (tx.counterparty_account ?? '').replace(/\D/g, '').length >= 10 ? tx.counterparty_account : null,
    auto_settle: true,
    start_date: tx.booking_date,
    note: `${AUTO_NOTE} з платежу «${(tx.title ?? '').slice(0, 80)}» на ${tx.counterparty_name ?? ''}`.slice(0, 1000),
    created_by: userId,
  }
  let { data, error } = await supabase.from('supplier_prepaid_accounts').insert(row).select('id').single()
  if (error && noStartCol(error.message)) {
    delete row.start_date
    ;({ data, error } = await supabase.from('supplier_prepaid_accounts').insert(row).select('id').single())
  }
  if (error || !data) return null
  return prepaidAccount(companyId, data.id as string)
}

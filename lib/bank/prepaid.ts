import { createServiceRoleClient } from '@/lib/supabase/server'
import { UA_CURRENCY, sameUaSupplier, uaSupplierCode } from '@/lib/country/ua'
import { addPaid, undoPurchaseMatch } from './purchase'
import { round2 } from './text'
import type { BankTx } from './matching'
import { accountForTx, allocatePrepaid, nameMatches, type PrepaidAccount } from './prepaid-core'

export * from './prepaid-core'

/**
 * Konta przedpłatowe u dostawców (migracja 161):
 *  - zasilenie = wydatek z wyciągu z bank_transactions.prepaid_account_id (status 'matched'),
 *  - faktura rozliczona z przedpłaty = wiersz purchase_invoice_payments (source 'prepaid') powiązany z zasileniem,
 *  - saldo = suma zasileń − suma rozliczonych faktur (matched_amount zasileń).
 * W księgach zasilenie to zapłata dostawcy (Wn 202 w obecnym planie kont wersji; w П(С)БО odpowiada mu 371/631), a faktura rozlicza się z tą zapłatą.
 */

const ACC_COLS = 'id, company_id, seller_nip, seller_name, counterparty_account, title_hint, auto_settle, active'
const TX_COLS = 'id, company_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, status, matched_amount'

const isMissing = (msg: string | undefined) => !!msg && /supplier_prepaid_accounts|prepaid_account_id|does not exist|schema cache/i.test(msg)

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
})

/** Konta przedpłatowe firmy (pusta lista, gdy baza jest bez migracji 161). */
export async function prepaidAccounts(companyId: string): Promise<PrepaidAccount[]> {
  const { data, error } = await createServiceRoleClient().from('supplier_prepaid_accounts').select(ACC_COLS).eq('company_id', companyId).order('seller_name')
  if (error) {
    if (isMissing(error.message)) return []
    throw new Error(error.message)
  }
  return (data ?? []).map(toAccount)
}

export async function prepaidAccount(companyId: string, id: string): Promise<PrepaidAccount | null> {
  const { data } = await createServiceRoleClient().from('supplier_prepaid_accounts').select(ACC_COLS).eq('id', id).eq('company_id', companyId).maybeSingle()
  return data ? toAccount(data) : null
}

const normTx = (r: Record<string, unknown>): BankTx => ({ ...(r as unknown as BankTx), amount: Number(r.amount), matched_amount: Number(r.matched_amount ?? 0) })

/** Zasilenia konta (wydatki z wyciągu), od najstarszego. */
async function topUps(accountId: string): Promise<BankTx[]> {
  const { data, error } = await createServiceRoleClient()
    .from('bank_transactions')
    .select(TX_COLS)
    .eq('prepaid_account_id', accountId)
    .lt('amount', 0)
    .neq('status', 'ignored')
    .order('booking_date', { ascending: true })
    .limit(2000)
  if (error) throw new Error(error.message)
  return (data ?? []).map(normTx)
}

export interface PrepaidSummary extends PrepaidAccount {
  currency: string
  topped_up: number
  settled: number
  balance: number
  top_ups: { id: string; booking_date: string; amount: number; used: number; title: string | null }[]
  invoices: { invoice_id: string; number: string | null; issue_date: string | null; amount: number; gross: number; tx_id: string | null }[]
  /** faktury od tego dostawcy jeszcze nieopłacone, mimo salda (np. sprzed pierwszego zasilenia) */
  open_invoices: { id: string; number: string | null; issue_date: string | null; remaining: number }[]
}

/** Saldo, zasilenia i rozliczone faktury każdego konta przedpłatowego firmy. */
export async function prepaidSummaries(companyId: string): Promise<PrepaidSummary[]> {
  const accounts = await prepaidAccounts(companyId)
  if (!accounts.length) return []
  const supabase = createServiceRoleClient()
  const { data: txRows } = await supabase
    .from('bank_transactions')
    .select(`${TX_COLS}, prepaid_account_id`)
    .eq('company_id', companyId)
    .in('prepaid_account_id', accounts.map(a => a.id))
    .lt('amount', 0)
    .neq('status', 'ignored')
    .order('booking_date', { ascending: true })
    .limit(5000)
  const txs = (txRows ?? []).map(r => ({ ...normTx(r), prepaid_account_id: r.prepaid_account_id as string }))
  const txIds = txs.map(t => t.id)
  const links: { bank_transaction_id: string; ksef_invoice_id: string; amount: number }[] = []
  for (let i = 0; i < txIds.length; i += 300) {
    const { data } = await supabase
      .from('purchase_invoice_payments')
      .select('bank_transaction_id, ksef_invoice_id, amount')
      .in('bank_transaction_id', txIds.slice(i, i + 300))
      .eq('company_id', companyId)
    for (const l of data ?? []) links.push({ bank_transaction_id: l.bank_transaction_id as string, ksef_invoice_id: l.ksef_invoice_id as string, amount: Number(l.amount) })
  }
  const invIds = [...new Set(links.map(l => l.ksef_invoice_id))]
  const invBy = new Map<string, { number: string | null; issue_date: string | null; gross: number }>()
  for (let i = 0; i < invIds.length; i += 300) {
    const { data } = await supabase.from('ksef_imported_invoices').select('id, invoice_number, issue_date, gross_amount').in('id', invIds.slice(i, i + 300))
    for (const d of data ?? []) invBy.set(d.id as string, { number: (d.invoice_number as string) ?? null, issue_date: (d.issue_date as string) ?? null, gross: Number(d.gross_amount ?? 0) })
  }
  const out: PrepaidSummary[] = []
  for (const a of accounts) {
    const mine = txs.filter(t => t.prepaid_account_id === a.id)
    const ids = new Set(mine.map(t => t.id))
    const myLinks = links.filter(l => ids.has(l.bank_transaction_id))
    const topped = round2(mine.reduce((s, t) => s + Math.abs(t.amount), 0))
    const settled = round2(myLinks.reduce((s, l) => s + l.amount, 0))
    const open = await openSellerInvoices(a).catch(() => [])
    out.push({
      ...a,
      currency: mine[0]?.currency || UA_CURRENCY,
      topped_up: topped,
      settled,
      balance: round2(topped - settled),
      top_ups: mine.map(t => ({ id: t.id, booking_date: t.booking_date, amount: Math.abs(t.amount), used: round2(myLinks.filter(l => l.bank_transaction_id === t.id).reduce((s, l) => s + l.amount, 0)), title: t.title })),
      invoices: myLinks
        .map(l => ({ invoice_id: l.ksef_invoice_id, tx_id: l.bank_transaction_id, amount: l.amount, ...(invBy.get(l.ksef_invoice_id) ?? { number: null, issue_date: null, gross: 0 }) }))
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

/** Nieopłacone faktury zakupowe od dostawcy konta (po ЄДРПОУ / РНОКПП, a bez kodu po nazwie). */
async function openSellerInvoices(account: PrepaidAccount): Promise<SellerInvoice[]> {
  let q = createServiceRoleClient()
    .from('ksef_imported_invoices')
    .select('id, invoice_number, issue_date, currency, gross_amount, paid_amount, payment_method, seller_name, seller_nip')
    .eq('company_id', account.company_id)
    .eq('subject_type', 'Subject2')
    .in('payment_status', ['unpaid', 'partial'])
    .not('review_status', 'in', '(rejected,hidden)')
    .gt('gross_amount', 0)
    .order('issue_date', { ascending: true })
    .limit(2000)
  // Kod dostawcy bywa zapisany na fakturze ze spacjami albo jako ІПН ПДВ – porównujemy same cyfry
  const code = uaSupplierCode(account.seller_nip)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return (data ?? [])
    .filter(r => (code ? sameUaSupplier(r.seller_nip as string, code) : nameMatches(account.seller_name, r.seller_name as string)))
    .map(r => ({
      id: r.id as string,
      number: (r.invoice_number as string) ?? null,
      issue_date: (r.issue_date as string) ?? null,
      currency: (r.currency as string) || UA_CURRENCY,
      remaining: round2(Math.max(0, Number(r.gross_amount ?? 0) - Number(r.paid_amount ?? 0))),
      payment_method: (r.payment_method as string) ?? null,
    }))
}

/**
 * Rozlicza nieopłacone faktury dostawcy z wolnego salda zasileń (najstarsze najpierw).
 * Pomija faktury sprzed pierwszego zasilenia i te, które użytkownik oznaczył ręcznie („user”),
 * chyba że wskazano konkretną fakturę (przycisk „Rozlicz z przedpłaty” na stronie faktury).
 */
export async function settlePrepaidAccount(account: PrepaidAccount, opts: { invoiceId?: string; userId?: string | null } = {}) {
  const supabase = createServiceRoleClient()
  const txs = await topUps(account.id)
  if (!txs.length) return { settled: 0, amount: 0 }
  const currency = txs[0].currency || UA_CURRENCY
  let invoices = (await openSellerInvoices(account)).filter(i => i.currency === currency)
  if (opts.invoiceId) invoices = invoices.filter(i => i.id === opts.invoiceId)
  else invoices = invoices.filter(i => i.payment_method !== 'user')
  const since = opts.invoiceId ? null : txs[0].booking_date
  const plan = allocatePrepaid(
    txs.filter(t => (t.currency || UA_CURRENCY) === currency).map(t => ({ id: t.id, booking_date: t.booking_date, free: round2(Math.abs(t.amount) - t.matched_amount) })),
    invoices.map(i => ({ id: i.id, issue_date: i.issue_date, remaining: i.remaining })),
    since,
  )
  if (!plan.length) return { settled: 0, amount: 0 }
  const txBy = new Map(txs.map(t => [t.id, t]))
  const invBy = new Map(invoices.map(i => [i.id, i]))
  const today = new Date().toISOString().slice(0, 10)
  for (const p of plan) {
    const tx = txBy.get(p.tx_id)!
    const inv = invBy.get(p.invoice_id)!
    // Data rozliczenia: wystawienie faktury (kompensata z przedpłatą), ale nie wcześniej niż zasilenie
    const date = [inv.issue_date ?? today, tx.booking_date].sort()[1]
    const { error } = await supabase.from('purchase_invoice_payments').insert({
      company_id: account.company_id,
      ksef_invoice_id: p.invoice_id,
      bank_transaction_id: p.tx_id,
      amount: p.amount,
      payment_date: date,
      split_payment: false,
      source: 'prepaid',
      note: `Зараховано з передоплати у ${account.seller_name} (поповнення від ${tx.booking_date})`.slice(0, 500),
      created_by: opts.userId ?? null,
    })
    if (error) throw new Error(error.message)
    await addPaid(p.invoice_id, p.amount, date)
    tx.matched_amount = round2(tx.matched_amount + p.amount)
    await supabase.from('bank_transactions').update({ matched_amount: tx.matched_amount }).eq('id', tx.id)
  }
  // Sposób zapłaty „z przedpłaty” na fakturach rozliczonych w całości (lista faktur pokazuje go pod statusem)
  const ids = [...new Set(plan.map(p => p.invoice_id))]
  await supabase.from('ksef_imported_invoices').update({ payment_method: 'prepaid' }).in('id', ids).eq('payment_status', 'paid').is('payment_method', null)
  return { settled: ids.length, amount: round2(plan.reduce((s, p) => s + p.amount, 0)) }
}

/** Rozlicza faktury wszystkich aktywnych kont przedpłatowych firmy (automatyczne rozliczanie włączone). */
export async function settleCompanyPrepaid(companyId: string, userId: string | null = null) {
  const accounts = (await prepaidAccounts(companyId)).filter(a => a.active && a.auto_settle)
  let settled = 0
  let amount = 0
  for (const a of accounts) {
    const r = await settlePrepaidAccount(a, { userId })
    settled += r.settled
    amount = round2(amount + r.amount)
  }
  return { settled, amount }
}

/** Codzienny przegląd: wszystkie firmy, które mają konta przedpłatowe. */
export async function settleAllPrepaid(deadline = Date.now() + 15_000) {
  const { data, error } = await createServiceRoleClient().from('supplier_prepaid_accounts').select('company_id').eq('active', true).eq('auto_settle', true).limit(5000)
  if (error) return { companies: 0, settled: 0, skipped: isMissing(error.message) ? 'brak migracji 161' : error.message }
  const ids = [...new Set((data ?? []).map(r => r.company_id as string))]
  let settled = 0
  for (const id of ids) {
    if (Date.now() > deadline) break
    settled += (await settleCompanyPrepaid(id).catch(() => ({ settled: 0 }))).settled
  }
  return { companies: ids.length, settled }
}

/**
 * Nowa faktura zakupowa: gdy dostawca ma konto przedpłatowe, rozlicz ją z salda.
 * Zwraca true, gdy dostawca ma aktywne konto (wtedy faktury nie oznaczamy jako zapłaconej kartą/gotówką).
 */
export async function settleInvoiceFromPrepaid(invoiceId: string): Promise<boolean> {
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('ksef_imported_invoices').select('id, company_id, subject_type, seller_nip, seller_name').eq('id', invoiceId).maybeSingle()
  if (!inv || inv.subject_type !== 'Subject2') return false
  const accounts = (await prepaidAccounts(inv.company_id as string)).filter(a => a.active)
  if (!accounts.length) return false
  const code = uaSupplierCode(inv.seller_nip as string)
  const account =
    accounts.find(a => !!code && sameUaSupplier(a.seller_nip, code)) ??
    accounts.find(a => !a.seller_nip && nameMatches(a.seller_name, inv.seller_name as string))
  if (!account) return false
  if (account.auto_settle) await settlePrepaidAccount(account)
  return true
}

/** Oznacza wydatek jako zasilenie konta przedpłatowego i od razu rozlicza z niego czekające faktury. */
export async function markTopUp(tx: BankTx, account: PrepaidAccount, userId: string | null, settle = true) {
  if (tx.amount >= 0) throw new Error('Поповненням передоплати може бути лише витрата')
  if (tx.matched_amount > 0.005) throw new Error('Спочатку скасуйте зіставлення з рахунком')
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('bank_transactions')
    .update({ prepaid_account_id: account.id, status: 'matched', matched_amount: 0 })
    .eq('id', tx.id)
    .eq('company_id', account.company_id)
  if (error) throw new Error(error.message)
  // Zapamiętaj rachunek odbiorcy, żeby kolejne zasilenia rozpoznać automatycznie
  if (!account.counterparty_account && tx.counterparty_account && tx.counterparty_account.replace(/\D/g, '').length >= 10) {
    await supabase.from('supplier_prepaid_accounts').update({ counterparty_account: tx.counterparty_account, updated_at: new Date().toISOString() }).eq('id', account.id)
  }
  return settle ? settlePrepaidAccount(account, { userId }) : { settled: 0, amount: 0 }
}

/** „To nie przedpłata”: cofa rozliczenia faktur z tego zasilenia i wraca operację do rozliczenia. */
export async function unmarkTopUp(tx: BankTx & { prepaid_account_id?: string | null }) {
  const supabase = createServiceRoleClient()
  await undoPurchaseMatch(tx)
  await supabase.from('bank_transactions').update({ prepaid_account_id: null, status: 'new', matched_amount: 0 }).eq('id', tx.id)
  // Faktury, które schodziły z tego zasilenia, mogą zejść z innych zasileń tego konta
  if (tx.prepaid_account_id) {
    const acc = await prepaidAccount(tx.company_id, tx.prepaid_account_id)
    if (acc?.active && acc.auto_settle) await settlePrepaidAccount(acc).catch(() => null)
  }
}

/** Cofa rozliczenie jednej faktury z przedpłaty; automat już jej nie rozliczy (payment_method 'user'). */
export async function unsettleInvoice(companyId: string, paymentId: string) {
  const supabase = createServiceRoleClient()
  const { data: p } = await supabase
    .from('purchase_invoice_payments')
    .select('id, ksef_invoice_id, bank_transaction_id, amount, source')
    .eq('id', paymentId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!p || p.source !== 'prepaid') throw new Error('Зарахування з передоплати не знайдено')
  await supabase.from('purchase_invoice_payments').delete().eq('id', p.id)
  await addPaid(p.ksef_invoice_id as string, -Number(p.amount), null)
  await supabase.from('ksef_imported_invoices').update({ payment_method: 'user' }).eq('id', p.ksef_invoice_id)
  if (p.bank_transaction_id) {
    const { data: t } = await supabase.from('bank_transactions').select('matched_amount').eq('id', p.bank_transaction_id).maybeSingle()
    if (t) await supabase.from('bank_transactions').update({ matched_amount: round2(Math.max(0, Number(t.matched_amount ?? 0) - Number(p.amount))) }).eq('id', p.bank_transaction_id)
  }
}

/**
 * Import wyciągu / „Dopasuj ponownie”: wydatki bez faktury, które trafiają na konto przedpłatowe
 * (ten sam rachunek, ЄДРПОУ / РНОКПП, słowo z tytułu albo nazwa dostawcy), oznacza jako zasilenia. Zmienia obiekty tx.
 */
export async function detectTopUps(companyId: string, txs: BankTx[], userId: string | null): Promise<Set<string>> {
  const found = new Set<string>()
  const out = txs.filter(t => t.amount < 0 && t.status === 'new' && t.matched_amount < 0.005)
  if (!out.length) return found
  const accounts = (await prepaidAccounts(companyId)).filter(a => a.active)
  if (!accounts.length) return found
  for (const tx of out) {
    const hit = accountForTx(tx, accounts)
    if (!hit) continue
    await markTopUp(tx, hit.account, userId, false)
    tx.status = 'matched'
    found.add(tx.id)
  }
  return found
}

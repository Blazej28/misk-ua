import { createServiceRoleClient } from '@/lib/supabase/server'
import type { ParsedTx } from './parse'
import { accountKey, assignKeys } from './dedupe'
import { applyMatch, autoPick, markAutoMatched, openInvoices, type BankTx } from './matching'
import { applyPurchaseMatch, openPurchaseInvoices } from './purchase'
import { autoPickPurchase } from './purchase-rank'
import { notifyUncovered } from './coverage'
import { linkPayoutsToBank } from '@/lib/ecommerce/server'
import { matchTaxPayments, notifyMissingTaxInfo } from '@/lib/tax/payments'
import { round2 } from './text'
import { ensureStatementAccount, syncCompanyAccounts, type StatementAccount } from './own-accounts'
import { detectTopUps, settleCompanyPrepaid } from './prepaid'
import { looksLikeTopUp } from './prepaid-core'
import { wrongLink } from './audit-core'
import { FIN_T } from '@/lib/financing/financing-texts'

/**
 * Zapisuje operacje z wyciągu (bez duplikatów), opcjonalnie dopasowuje wpłaty do faktur sprzedaży
 * i wydatki do faktur zakupowych, a operacje bez pokrycia w fakturach zgłasza w powiadomieniach.
 */
export async function saveStatement(opts: {
  companyId: string
  userId: string
  fileName: string
  format: string
  account: string | null
  bankAccountId: string | null
  transactions: ParsedTx[]
  auto: boolean
  fileHash?: string | null
  /** Indeksy operacji, których użytkownik nie chce zapisać (odznaczone w podglądzie). Klucze liczone są z całej listy. */
  exclude?: Set<number>
  /** Klucze duplikatów z findExisting (lib/bank/dedupe.ts); bez nich — numer kolejny w pliku (assignKeys). */
  keys?: string[]
}): Promise<{ error: string } | { error?: undefined; result: Record<string, unknown> }> {
  const { companyId, transactions } = opts
  const supabase = createServiceRoleClient()

  // Rachunek: z numeru na wyciągu (nowy numer od razu dopisujemy do rachunków firmy), a gdy wyciąg go nie ma — wybrany
  let accountId = opts.bankAccountId
  const { data: accounts } = await supabase.from('company_bank_accounts').select('id, account_number').eq('company_id', companyId)
  if (accountId && !(accounts ?? []).some(a => a.id === accountId)) accountId = null
  let stmt: StatementAccount | null = null
  if (opts.account) {
    stmt = await ensureStatementAccount(supabase, companyId, opts.account).catch(() => null)
    if (stmt?.id) accountId = stmt.id
    else {
      const digits = opts.account.replace(/\D/g, '').slice(-26)
      const hit = digits.length >= 10 ? (accounts ?? []).find(a => (a.account_number ?? '').replace(/\D/g, '').slice(-26) === digits) : undefined
      if (hit) accountId = hit.id
    }
  }
  const acc = accountKey(opts.account, (accounts ?? []).find(a => a.id === accountId)?.account_number)

  const dates = transactions.filter((_, i) => !opts.exclude?.has(i)).map(t => t.booking_date).sort()
  const { data: imp, error: impErr } = await supabase
    .from('bank_imports')
    .insert({
      company_id: companyId,
      bank_account_id: accountId,
      file_name: opts.fileName.slice(0, 200),
      format: opts.format,
      date_from: dates[0],
      date_to: dates[dates.length - 1],
      total_count: transactions.length - (opts.exclude?.size ?? 0),
      created_by: opts.userId,
      ...(opts.fileHash ? { file_hash: opts.fileHash } : {}),
      ...(acc !== '-' ? { account_number: acc } : {}),
    })
    .select('id')
    .single()
  if (impErr) return { error: impErr.message }

  // Klucz: rachunek + data + kwota + waluta + numer kolejny (lib/bank/dedupe.ts). Nowe operacje mają wolny numer
  // w grupie (findExisting), a baza i tak odrzuca istniejące klucze — ponowne wgranie nie dubluje operacji.
  const keys = opts.keys?.length === transactions.length ? opts.keys : assignKeys(acc, transactions)
  const chosen = transactions.map((t, i) => ({ t, i })).filter(x => !opts.exclude?.has(x.i))
  if (!chosen.length) return { error: 'Brak operacji do zapisania' }
  const rows = chosen.map(({ t, i }) => {
    const key = keys[i]
    return {
      company_id: companyId,
      import_id: imp.id,
      bank_account_id: accountId,
      booking_date: t.booking_date,
      amount: t.amount,
      currency: t.currency,
      counterparty_name: t.counterparty_name?.slice(0, 300) ?? null,
      counterparty_account: t.counterparty_account?.slice(0, 40) ?? null,
      title: t.title?.slice(0, 1000) ?? null,
      bank_ref: t.bank_ref?.slice(0, 100) ?? null,
      dedupe_key: key,
    }
  })
  // Paczkami: cała historia rachunku to kilka tysięcy operacji naraz
  const inserted: unknown[] = []
  for (let i = 0; i < rows.length; i += 1000) {
    const { data, error } = await supabase
      .from('bank_transactions')
      .upsert(rows.slice(i, i + 1000), { onConflict: 'company_id,dedupe_key', ignoreDuplicates: true })
      .select('id, company_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, status, matched_amount')
    if (error) return { error: error.message }
    inserted.push(...(data ?? []))
  }

  const errors: string[] = []
  const txs = ((inserted ?? []) as BankTx[]).map(raw => ({ ...raw, amount: Number(raw.amount), matched_amount: Number(raw.matched_amount) }))

  // Przelewy między rachunkami firmy (zasilenia, przeksięgowania VAT) nie są przychodem ani kosztem:
  // oznaczamy je i parujemy przed dopasowaniem do faktur, żeby nie trafiły na fakturę ani do „bez pokrycia”.
  const sync = txs.length ? await syncCompanyAccounts(companyId).catch(e => ({ detected: [], changed: 0, error: (e as Error).message })) : null
  const transferIds = new Set<string>()
  if (sync && sync.changed && txs.length) {
    for (let i = 0; i < txs.length; i += 300) {
      const { data: tr } = await supabase
        .from('bank_transactions')
        .select('id')
        .in('id', txs.slice(i, i + 300).map(t => t.id))
        .in('transfer_kind', ['own', 'vat'])
      for (const r of tr ?? []) transferIds.add(r.id)
    }
  }
  // Зведені виплати Prom.ua / Rozetka / LiqPay / WayForPay / PayPal (продаж через інтернет): переказ у виписці
  // повʼязується з виплатою і не шукає рахунку; без міграції 250 нічого не робить
  const shopIds: Set<string> = txs.some(t => t.amount > 0)
    ? await linkPayoutsToBank(companyId, txs.filter(t => t.amount > 0 && !transferIds.has(t.id)).map(t => t.id)).catch(() => new Set<string>())
    : new Set<string>()
  const toMatch = txs.filter(t => !transferIds.has(t.id) && !shopIds.has(t.id))
  let matched = 0
  let matchedPurchases = 0
  let prepaid = 0
  let prepaidSettled = 0
  let prepaidIds = new Set<string>()
  if (opts.auto) {
    const r = await autoMatchTransactions(companyId, toMatch, opts.userId)
    matched = r.matched
    matchedPurchases = r.matchedPurchases
    prepaid = r.prepaid
    prepaidIds = r.prepaidIds
    prepaidSettled = r.prepaidSettled
    errors.push(...r.errors)
  }
  const newCount = txs.length
  const uncovered = newCount
    ? await notifyUncovered({ companyId, importId: imp.id, fileName: opts.fileName.slice(0, 200), txs: toMatch.filter(t => !prepaidIds.has(t.id)), currency: txs[0]?.currency ?? 'UAH' }).catch(() => null)
    : null
  // Przelewy do US/ZUS: przypisanie do zobowiązań od księgowej, a bez zobowiązania – powiadomienie
  // Karty / BLIK z faktur i paragonów „do zwrotu” albo „brak wyciągu”: sprawdź ponownie na nowym wyciągu
  if (newCount) {
    const { recheckSpotRefunds } = await import('@/lib/invoicing/paid-on-spot')
    await recheckSpotRefunds(companyId).catch(e => console.error('[bank/save] paid-on-spot:', (e as Error).message))
  }
  const tax = newCount ? await matchTaxPayments(companyId, { txIds: txs.map(t => t.id) }).catch(() => null) : null
  if (tax?.missing.length) await notifyMissingTaxInfo(companyId, tax.missing).catch(() => null)
  await supabase.from('bank_imports').update({ new_count: newCount, matched_count: matched + matchedPurchases }).eq('id', imp.id)
  return {
    result: {
      format: opts.format,
      total: chosen.length,
      new: newCount,
      duplicates: chosen.length - newCount,
      incoming: txs.filter(t => t.amount > 0).length,
      outgoing: txs.filter(t => t.amount < 0).length,
      matched,
      matched_purchases: matchedPurchases,
      prepaid_top_ups: prepaid,
      prepaid_settled: prepaidSettled,
      tax_matched: tax?.linked.length ?? 0,
      tax_missing_info: tax?.missing.length ?? 0,
      uncovered: uncovered ?? { count: 0, outgoing: 0, outgoingSum: 0, incoming: 0, incomingSum: 0 },
      import_id: imp.id,
      account_id: accountId,
      transfers: transferIds.size,
      new_account: stmt?.created ? { id: stmt.created.id, account_number: stmt.created.account_number, bank_name: stmt.created.bank_name, kind: stmt.created.kind } : null,
      detected_accounts: (sync?.detected ?? []).map(a => ({ id: a.id, account_number: a.account_number, kind: a.kind })),
      account_problem: stmt && !stmt.id && !stmt.check.valid && stmt.check.number ? `Numer rachunku z wyciągu ${stmt.check.number}: ${stmt.check.problem}. Wyciąg zapisano bez przypisania do nowego rachunku.` : null,
      warnings: errors,
    },
  }
}

/**
 * Automatyczne dopasowanie operacji: wpływy → faktury sprzedaży, wydatki → faktury zakupowe z KSeF.
 * Dopasowuje tylko pewne trafienia (autoPick / autoPickPurchase); resztę zostawia do ręcznego wyboru.
 * Zmienia przekazane obiekty tx (matched_amount, status).
 */
export async function autoMatchTransactions(
  companyId: string,
  txs: BankTx[],
  userId: string | null,
): Promise<{ matched: number; matchedPurchases: number; prepaid: number; prepaidIds: Set<string>; prepaidSettled: number; errors: string[] }> {
  let matched = 0
  let matchedPurchases = 0
  let prepaidIds = new Set<string>()
  let prepaidSettled = 0
  const errors: string[] = []
  const autoIds: string[] = []

  let invoices = txs.some(t => t.amount > 0) ? await openInvoices(companyId) : []
  for (const tx of txs) {
    if (tx.amount <= 0 || !invoices.length) continue
    const pick = autoPick(tx, invoices)
    if (!pick) continue
    try {
      tx.matched_amount = await applyMatch(tx, pick, userId)
      tx.status = 'matched'
      matched++
      autoIds.push(tx.id)
      // Zaktualizuj lokalnie zapłacone kwoty, żeby kolejna wpłata nie trafiła na tę samą fakturę
      invoices = invoices.map(inv => {
        const p = pick.find(x => x.source === inv.source && x.id === inv.id)
        return p ? { ...inv, paid_amount: inv.paid_amount + p.amount } : inv
      })
    } catch (e) {
      errors.push((e as Error).message)
    }
  }

  // Wydatki → faktury zakupowe z KSeF
  let purchases = txs.some(t => t.amount < 0) ? await openPurchaseInvoices(companyId) : []
  let purchaseError = false
  for (const tx of txs) {
    if (tx.amount >= 0 || !purchases.length || purchaseError) continue
    // Zasilenie konta u dostawcy to nie zapłata pojedynczej faktury – zajmują się nim konta przedpłatowe niżej
    // (inaczej zasilenie łączyło się z fakturą innej firmy o tej samej kwocie)
    if (looksLikeTopUp(tx)) continue
    const pick = autoPickPurchase(tx, purchases)
    if (!pick) continue
    // Przelew do urzędu bez numeru faktury w tytule to podatek / odvod, nie zapłata faktury
    if (pick.some(p => wrongLink(tx, purchases.find(i => i.id === p.id) ?? { number: null, seller_name: null, seller_nip: null }) === 'tax')) continue
    try {
      tx.matched_amount = await applyPurchaseMatch(tx, pick, userId)
      tx.status = 'matched'
      matchedPurchases++
      autoIds.push(tx.id)
      purchases = purchases.map(inv => {
        const p = pick.find(x => x.id === inv.id)
        return p ? { ...inv, paid_amount: round2(inv.paid_amount + p.amount) } : inv
      })
    } catch (e) {
      const msg = (e as Error).message
      // Bez migracji 019 nie ma tabeli powiązań — nie próbujemy dalej
      if (/purchase_invoice_payments|does not exist|schema cache/i.test(msg)) {
        purchaseError = true
        errors.push('Dopasowanie do faktur zakupowych wymaga uruchomienia w Supabase skryptu scripts/019-wyciag-faktury-zakupowe.sql')
      } else errors.push(msg)
    }
  }

  await markAutoMatched(autoIds).catch(() => null)

  // Wydatki bez faktury na konto przedpłatowe dostawcy (np. поповнення паливної картки ОККО) → zasilenia,
  // a potem czekające faktury tych dostawców schodzą z salda przedpłaty
  try {
    prepaidIds = await detectTopUps(companyId, txs, userId)
    prepaidSettled = (await settleCompanyPrepaid(companyId, userId)).settled
  } catch (e) {
    errors.push(`Передоплати постачальникам: ${(e as Error).message}`)
  }
  // Надходження й повернення позик / безвідсоткових позик із реєстру (Рахунки фірми → Позики та фінансування)
  try {
    const { autoPinFinancing } = await import('@/lib/financing/store')
    await autoPinFinancing(companyId, txs.filter(t => !prepaidIds.has(t.id)))
  } catch (e) {
    errors.push(`${FIN_T.tab}: ${(e as Error).message}`)
  }
  return { matched, matchedPurchases, prepaid: prepaidIds.size, prepaidIds, prepaidSettled, errors }
}

const TX_COLS = 'id, company_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, status, matched_amount'

/**
 * „Dopasuj ponownie”: przechodzi tylko po operacjach jeszcze nierozliczonych (status 'new', nic nie dopasowano).
 * Rozliczonych i pominiętych nie rusza. Wpływy i wydatki dopasowuje tak samo jak przy imporcie wyciągu.
 */
export async function rematchUnmatched(companyId: string, userId: string | null) {
  const supabase = createServiceRoleClient()
  // Najpierw rachunki firmy i przelewy własne — tych nie dopasowujemy do faktur
  await syncCompanyAccounts(companyId).catch(() => null)
  const txs: BankTx[] = []
  const PAGE = 1000
  let cols = `${TX_COLS}, transfer_kind`
  const page = (from: number) =>
    supabase
      .from('bank_transactions')
      .select(cols)
      .eq('company_id', companyId)
      .eq('status', 'new')
      .order('booking_date', { ascending: true })
      .range(from, from + PAGE - 1)
  for (let from = 0; from < 10000; from += PAGE) {
    let { data, error } = await page(from)
    if (error && /transfer_kind/.test(error.message) && cols !== TX_COLS) {
      // Baza bez migracji 025
      cols = TX_COLS
      ;({ data, error } = await page(from))
    }
    if (error) throw new Error(error.message)
    const rows = ((data ?? []) as unknown as (BankTx & { transfer_kind?: string | null })[])
      .filter(r => r.transfer_kind !== 'own' && r.transfer_kind !== 'vat')
      .map(r => ({ ...r, amount: Number(r.amount), matched_amount: Number(r.matched_amount ?? 0) }))
      .filter(r => r.status === 'new' && r.matched_amount < 0.005)
    txs.push(...rows)
    if ((data ?? []).length < PAGE) break
  }
  // Operacje, przy których ktoś cofnął dopasowanie, automat zostawia do ręcznego wyboru (migracja UA 216)
  const blocked = new Set<string>()
  for (let i = 0; i < txs.length; i += 300) {
    const { data: b, error: bErr } = await supabase.from('bank_transactions').select('id').in('id', txs.slice(i, i + 300).map(t => t.id)).eq('auto_match_blocked', true)
    if (bErr) break
    for (const x of b ?? []) blocked.add(x.id as string)
  }
  if (blocked.size) txs.splice(0, txs.length, ...txs.filter(t => !blocked.has(t.id)))
  const r = await autoMatchTransactions(companyId, txs, userId)
  return {
    checked: txs.length,
    incoming: txs.filter(t => t.amount > 0).length,
    outgoing: txs.filter(t => t.amount < 0).length,
    matched: r.matched,
    matched_purchases: r.matchedPurchases,
    prepaid_top_ups: r.prepaid,
    prepaid_settled: r.prepaidSettled,
    warnings: r.errors,
  }
}

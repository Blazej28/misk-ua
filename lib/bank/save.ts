import { FIN_T } from '@/lib/financing/financing-texts'
import { readChecked, readLogged } from '@/lib/supabase/checked'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/fetch-all'
import type { ParsedTx } from './parse'
import { accountKey, assignKeys, isLaterTwin } from './dedupe'
import { applyMatch, autoPick, markAutoMatched, openInvoices, type BankTx } from './matching'
import { linkPayuPayouts } from '@/lib/payu/server'
import { linkPayoutsToBank } from '@/lib/ecommerce/server'
import { applyPurchaseMatch, openPurchaseInvoices } from './purchase'
import { autoPickPurchase } from './purchase-rank'
import { notifyUncovered } from './coverage'
import { matchTaxPayments, notifyMissingTaxInfo } from '@/lib/tax/payments'
import { fillTaxHistoryFromBank, markTaxHistoryFilled } from '@/lib/tax/history'
import { ensureStatementAccount, syncCompanyAccounts, type StatementAccount } from './own-accounts'
import { detectTopUps, settleCompanyPrepaid } from './prepaid'
import { looksLikeTopUp } from './prepaid-core'
import { isMarketplaceTx } from './purchase-group'
import { wrongLink } from './audit-core'
import { round2 } from '@/lib/utils'
import { safeErrorText } from '@/lib/security/safe-error'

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
  const { data: accounts } = await readChecked(
    supabase.from('company_bank_accounts').select('id, account_number').eq('company_id', companyId),
  )
  if (accountId && !(accounts ?? []).some(a => a.id === accountId)) accountId = null
  let stmt: StatementAccount | null = null
  if (opts.account) {
    stmt = await ensureStatementAccount(supabase, companyId, opts.account).catch(() => null)
    if (stmt?.id) accountId = stmt.id
    else {
      const digits = opts.account.replace(/\D/g, '').slice(-26)
      const hit =
        digits.length >= 10
          ? (accounts ?? []).find(a => (a.account_number ?? '').replace(/\D/g, '').slice(-26) === digits)
          : undefined
      if (hit) accountId = hit.id
    }
  }
  const acc = accountKey(opts.account, (accounts ?? []).find(a => a.id === accountId)?.account_number)

  const dates = transactions
    .filter((_, i) => !opts.exclude?.has(i))
    .map(t => t.booking_date)
    .sort()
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
  if (impErr) return { error: safeErrorText(impErr.message) }
  // Ten sam plik wgrany drugi raz równocześnie (podwójne kliknięcie, dwie karty): oba wgrania nie widzą jeszcze swoich
  // operacji, więc blokada dubli nie działa (zdarzało się, że ten sam wyciąg zapisywał się dwa razy w 2 sekundy).
  // Zostaje wgranie, które zaczęło się pierwsze; późniejsze w ciągu 2 minut jest wycofywane.
  if (opts.fileHash && (await concurrentTwin(supabase, companyId, opts.fileHash, imp.id))) {
    await supabase.from('bank_imports').delete().eq('id', imp.id)
    return {
      error:
        'Ten sam plik jest właśnie wgrywany (drugie kliknięcie albo druga karta). Poczekaj na wynik pierwszego wgrania – operacji nie zdublowano.',
    }
  }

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
      .select(
        'id, company_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, status, matched_amount',
      )
    if (error) return { error: safeErrorText(error.message) }
    inserted.push(...(data ?? []))
  }

  const errors: string[] = []
  const txs = ((inserted ?? []) as BankTx[]).map(raw => ({
    ...raw,
    amount: Number(raw.amount),
    matched_amount: Number(raw.matched_amount),
  }))

  // Przelewy między rachunkami firmy (zasilenia, przeksięgowania VAT) nie są przychodem ani kosztem:
  // oznaczamy je i parujemy przed dopasowaniem do faktur, żeby nie trafiły na fakturę ani do „bez pokrycia”.
  const sync = txs.length
    ? await syncCompanyAccounts(companyId).catch(e => ({ detected: [], changed: 0, error: (e as Error).message }))
    : null
  const transferIds = new Set<string>()
  if (sync && sync.changed && txs.length) {
    for (let i = 0; i < txs.length; i += 300) {
      const { data: tr } = await readLogged(
        supabase
          .from('bank_transactions')
          .select('id')
          .in(
            'id',
            txs.slice(i, i + 300).map(t => t.id),
          )
          .in('transfer_kind', ['own', 'vat']),
      )
      for (const r of tr ?? []) transferIds.add(r.id)
    }
  }
  // Зведені виплати Prom.ua / Rozetka / LiqPay / WayForPay / PayPal (продаж через інтернет): переказ у виписці
  // повʼязується з виплатою і не шукає рахунку; без міграції 250 нічого не робить
  const shopIds: Set<string> = txs.some(t => t.amount > 0)
    ? await linkPayoutsToBank(
        companyId,
        txs.filter(t => t.amount > 0 && !transferIds.has(t.id)).map(t => t.id),
      ).catch(() => new Set<string>())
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
    ? await notifyUncovered({
        companyId,
        importId: imp.id,
        fileName: opts.fileName.slice(0, 200),
        txs: toMatch.filter(t => !prepaidIds.has(t.id)),
        currency: txs[0]?.currency ?? 'UAH',
      }).catch(() => null)
    : null
  // Przelewy do US/ZUS: przypisanie do zobowiązań od księgowej, a bez zobowiązania – powiadomienie
  // Karty / BLIK z faktur i paragonów „do zwrotu” albo „brak wyciągu”: sprawdź ponownie na nowym wyciągu
  if (newCount) {
    const { recheckSpotRefunds } = await import('@/lib/invoicing/paid-on-spot')
    await recheckSpotRefunds(companyId).catch(e => console.error('[bank/save] paid-on-spot:', (e as Error).message))
  }
  const tax = newCount ? await matchTaxPayments(companyId, { txIds: txs.map(t => t.id) }).catch(() => null) : null
  if (tax?.missing.length) await notifyMissingTaxInfo(companyId, tax.missing).catch(() => null)
  await supabase
    .from('bank_imports')
    .update({ new_count: newCount, matched_count: matched + matchedPurchases })
    .eq('id', imp.id)
  // Waluta rachunku z operacji: rachunek dopisany z numeru (domyślnie PLN), a wyciąg jest w EUR – poprawiamy,
  // gdy wszystkie operacje rachunku są w jednej, innej walucie (kafelek pokazywał 44,31 PLN zamiast EUR)
  if (accountId && txs.length) {
    const cur = (txs[0].currency || 'UAH').toUpperCase()
    if (txs.every(t => (t.currency || 'UAH').toUpperCase() === cur)) {
      const { data: accRow } = await readLogged(
        supabase.from('company_bank_accounts').select('currency').eq('id', accountId).maybeSingle(),
      )
      if (accRow && (accRow.currency || 'UAH').toUpperCase() !== cur) {
        const { count } = await supabase
          .from('bank_transactions')
          .select('id', { count: 'exact', head: true })
          .eq('bank_account_id', accountId)
          .neq('currency', cur)
        if (count === 0)
          await supabase
            .from('company_bank_accounts')
            .update({ currency: cur })
            .eq('id', accountId)
            .eq('company_id', companyId)
      }
    }
  }
  // Kontrola salda z bankiem po wgraniu pliku (połączenie z bankiem samo pobiera saldo — tam pomijamy)
  if (accountId && opts.format !== 'enable_banking') {
    const { balanceWarning } = await import('@/lib/bank/balance-check')
    const w = await balanceWarning(supabase, companyId, accountId).catch(() => null)
    if (w) {
      errors.unshift(w)
      // Zespół MiSK też to widzi (Panel superadmina → Błędy): klient wgrał plik, a saldo dalej nie zgadza się z bankiem
      await supabase
        .from('user_error_events')
        .insert({
          company_id: companyId,
          source: 'audit',
          path: `/invoices/bank/accounts/${accountId}`,
          message: `Po wgraniu „${opts.fileName.slice(0, 120)}”: ${w}`.slice(0, 1000),
          detail: { import_id: String(imp.id), bank_account_id: String(accountId) },
          user_id: opts.userId || null,
          user_name: 'Kontrola salda',
        })
        .then(
          () => null,
          () => null,
        )
    }
  }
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
      new_account: stmt?.created
        ? {
            id: stmt.created.id,
            account_number: stmt.created.account_number,
            bank_name: stmt.created.bank_name,
            kind: stmt.created.kind,
          }
        : null,
      detected_accounts: (sync?.detected ?? []).map(a => ({
        id: a.id,
        account_number: a.account_number,
        kind: a.kind,
      })),
      account_problem:
        stmt && !stmt.id && !stmt.check.valid && stmt.check.number
          ? `Numer rachunku z wyciągu ${stmt.check.number}: ${stmt.check.problem}. Wyciąg zapisano bez przypisania do nowego rachunku.`
          : null,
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
): Promise<{
  matched: number
  matchedPurchases: number
  prepaid: number
  prepaidIds: Set<string>
  prepaidSettled: number
  errors: string[]
}> {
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
    if (
      pick.some(
        p =>
          wrongLink(tx, purchases.find(i => i.id === p.id) ?? { number: null, seller_name: null, seller_nip: null }) ===
          'tax',
      )
    )
      continue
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
        errors.push(
          'Dopasowanie do faktur zakupowych wymaga uruchomienia w Supabase skryptu scripts/019-wyciag-faktury-zakupowe.sql',
        )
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
    await autoPinFinancing(
      companyId,
      txs.filter(t => !prepaidIds.has(t.id)),
    )
  } catch (e) {
    errors.push(`${FIN_T.tab}: ${(e as Error).message}`)
  }
  return { matched, matchedPurchases, prepaid: prepaidIds.size, prepaidIds, prepaidSettled, errors }
}

const TX_COLS =
  'id, company_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, status, matched_amount'

/** Płatności Allegro za kilka faktur naraz: pewne zestawy łączymy bez pytania, resztę pokazuje „Sprawdź i połącz”. */
async function matchSureGroups(companyId: string, txs: BankTx[], userId: string | null): Promise<number> {
  if (!txs.some(t => t.amount < 0 && t.status === 'new' && isMarketplaceTx(t))) return 0
  const { sureMarketplaceGroups } = await import('./purchase-group-server')
  const done: string[] = []
  for (const [tx, parts] of await sureMarketplaceGroups(companyId, txs)) {
    try {
      tx.matched_amount = await applyPurchaseMatch(tx, parts, userId)
      tx.status = 'matched'
      done.push(tx.id)
    } catch {
      // Operację albo fakturę ktoś właśnie rozliczył – zostaje do następnego przebiegu
    }
  }
  await markAutoMatched(done).catch(() => null)
  return done.length
}

/**
 * „Dopasuj ponownie”: przechodzi tylko po operacjach jeszcze nierozliczonych (status 'new', nic nie dopasowano).
 * Rozliczonych i pominiętych nie rusza. Wpływy i wydatki dopasowuje tak samo jak przy imporcie wyciągu.
 */
export async function rematchUnmatched(companyId: string, userId: string | null, opts: { sync?: boolean } = {}) {
  const supabase = createServiceRoleClient()
  // Najpierw rachunki firmy i przelewy własne — tych nie dopasowujemy do faktur. To odczyt wszystkich operacji firmy,
  // dlatego automat co godzinę pomija go, gdy nic się nie zmieniło (transferSyncDue)
  if (opts.sync !== false) await syncCompanyAccounts(companyId).catch(() => null)
  const txs: BankTx[] = []
  const PAGE = 1000
  // Kolumny z późniejszych migracji (025 i 234); bez nich działa jak dotąd
  let cols = `${TX_COLS}, transfer_kind, auto_match_blocked`
  const page = (from: number) =>
    supabase
      .from('bank_transactions')
      .select(cols)
      .eq('company_id', companyId)
      .eq('status', 'new')
      .order('booking_date', { ascending: true })
      .order('id')
      .range(from, from + PAGE - 1)
  for (let from = 0; from < 10000; from += PAGE) {
    let { data, error } = await page(from)
    for (const late of ['auto_match_blocked', 'transfer_kind']) {
      if (!error?.message.includes(late) || !cols.includes(late)) continue
      cols = cols.replace(`, ${late}`, '')
      ;({ data, error } = await page(from))
    }
    if (error) throw new Error(error.message)
    // Błąd odczytu przerywa przebieg, żeby automat nie rozliczył celowo odłączonych przelewów (SEC-34)
    // auto_match_blocked: ktoś cofnął dopasowanie – automat zostawia operację do ręcznego wyboru
    const rows = (
      (data ?? []) as unknown as (BankTx & { transfer_kind?: string | null; auto_match_blocked?: boolean })[]
    )
      .filter(r => r.transfer_kind !== 'own' && r.transfer_kind !== 'vat' && r.auto_match_blocked !== true)
      .map(r => ({ ...r, amount: Number(r.amount), matched_amount: Number(r.matched_amount ?? 0) }))
      .filter(r => r.status === 'new' && r.matched_amount < 0.005)
    txs.push(...rows)
    if ((data ?? []).length < PAGE) break
  }
  const r = await autoMatchTransactions(companyId, txs, userId)
  const groups = await matchSureGroups(companyId, txs, userId).catch(e => {
    r.errors.push(`Kilka faktur z jednej płatności: ${(e as Error).message}`)
    return 0
  })
  return {
    checked: txs.length,
    incoming: txs.filter(t => t.amount > 0).length,
    outgoing: txs.filter(t => t.amount < 0).length,
    matched: r.matched,
    matched_purchases: r.matchedPurchases + groups,
    prepaid_top_ups: r.prepaid,
    prepaid_settled: r.prepaidSettled,
    warnings: r.errors,
  }
}

/** Czy ten sam plik wgrywa się równocześnie i to wgranie zaczęło się wcześniej (remis: mniejsze id) – patrz saveStatement. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function concurrentTwin(supabase: any, companyId: string, hash: string, ownId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('bank_imports')
    .select('id, created_at')
    .eq('company_id', companyId)
    .eq('file_hash', hash)
    .gte('created_at', new Date(Date.now() - 120_000).toISOString())
  if (error || !data?.length) return false
  const own = data.find((r: { id: string }) => r.id === ownId)
  if (!own) return false
  return isLaterTwin(own, data)
}

const TRANSFER_SYNC_HOURS = 6

/**
 * Czy w tej godzinie automat ma też odświeżyć przelewy własne firmy: raz na 6 godzin, każda firma w swojej godzinie.
 * Wynik zależy tylko od operacji i rachunków, a wgranie, pobranie albo usunięcie wyciągu i każda zmiana rachunku
 * odświeżają go od razu – ten przebieg tylko naprawia odświeżenie, które się nie udało.
 */
export function transferSyncDue(companyId: string, now = Date.now()): boolean {
  let slot = 0
  for (const c of companyId) slot = (slot * 31 + c.charCodeAt(0)) % 9973
  return (Math.floor(now / 3_600_000) + slot) % TRANSFER_SYNC_HOURS === 0
}

/** Firmy do ponownego dopasowania w automacie: z nierozliczonymi operacjami z ostatnich 400 dni. */
export async function companiesToRematch(): Promise<string[]> {
  const supabase = createServiceRoleClient()
  const since = new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 10)
  // Jedna tablica (migracja 538): lista w wierszach kończy się w API na 1000 firmach
  const list = await supabase.rpc('misk_companies_to_rematch', { p_since: since })
  if (Array.isArray(list.data)) return (list.data as string[]).slice().sort()
  // Lista firm z bazy (DISTINCT, migracja 334) – dawniej 1000 wierszy operacji ucinało listę firm (B-03)
  const rpc = await supabase.rpc('misk_companies_with_new_bank_tx', { p_since: since })
  return (
    rpc.error
      ? [
          ...new Set(
            (
              await fetchAll((a, b) =>
                supabase
                  .from('bank_transactions')
                  .select('company_id')
                  .eq('status', 'new')
                  .gte('booking_date', since)
                  .order('id')
                  .range(a, b),
              )
            ).map(r => r.company_id as string),
          ),
        ]
      : ((rpc.data ?? []) as unknown[]).map(r => String(typeof r === 'object' && r ? Object.values(r)[0] : r))
  ).sort()
}

/** Dopasowanie jednej firmy w automacie (kolejka zadań albo pętla niżej). */
export const rematchCompany = (companyId: string) =>
  rematchUnmatched(companyId, null, { sync: transferSyncDue(companyId) })

/**
 * Ponowne dopasowanie w cronie: łapie faktury, które przyszły po przelewie, i nowe reguły dopasowania bez klikania
 * „Dopasuj ponownie”. Droga bez kolejki zadań (baza przed migracją 538).
 */
export async function runScheduledRematch(deadline: number) {
  const all = await companiesToRematch()
  // Co godzinę zaczynamy od innej firmy (licznik godzin, nie tylko 24 punkty startu), żeby limit czasu nie pomijał
  // stale tych z końca listy
  const shift = all.length ? Math.floor(Date.now() / 3_600_000) % all.length : 0
  const companies = [...all.slice(shift), ...all.slice(0, shift)]
  const out = { companies: companies.length, done: 0, matched: 0, matched_purchases: 0, errors: 0 }
  for (const id of companies) {
    if (Date.now() > deadline) break
    try {
      const r = await rematchCompany(id)
      out.matched += r.matched
      out.matched_purchases += r.matched_purchases
    } catch {
      out.errors++
    }
    out.done++
  }
  return out
}

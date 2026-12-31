import { NextRequest, NextResponse } from 'next/server'
import { allRows, chunks, firstRows, listLimit } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { openInvoices, rankCandidates, rankRefunds, refundTargets, type BankTx } from '@/lib/bank/matching'
import { openPurchaseInvoices } from '@/lib/bank/purchase'
import { noInvoiceReason, rankPurchaseCandidates } from '@/lib/bank/purchase-rank'
import { isMarketplaceTx, marketplacePool } from '@/lib/bank/purchase-group'
import { marketplaceGroups } from '@/lib/bank/purchase-group-server'
import { isUncovered } from '@/lib/bank/coverage'
import { paymentState, taxTxKind } from '@/lib/tax/match'
import { settledPeriods } from '@/lib/tax/payments'
import { accountForTx, looksLikeTopUp, prepaidAccounts } from '@/lib/bank/prepaid'
import { bankVisibility, filterTxQuery } from '@/lib/bank/accountant-visibility'

export const dynamic = 'force-dynamic'

/** Powiązania operacji porcjami: długi adres z tysiącem identyfikatorów baza odrzuca. Bez tabeli – pusto. */
async function byIds<R>(
  ids: string[],
  build: (part: string[]) => PromiseLike<{ data: R[] | null; error: { message: string } | null }>,
): Promise<R[]> {
  const parts = await Promise.all(chunks(ids).map(part => allRows(build(part))))
  // Brak tabeli = brak powiązań; każdy inny błąd pokazałby operację jako nierozliczoną (audyt A-10)
  const failed = parts.find(r => r.error && !isMissingTable(r.error))?.error
  if (failed) throw new Error(failed.message)
  return parts.flatMap(r => r.data ?? [])
}

/**
 * GET /api/invoicing/bank/transactions?company_id&status=todo|uncovered|matched|ignored|outgoing|transfers|prepaid|all[&import_id][&bank_account_id]
 *  - prepaid: zasilenia kont przedpłatowych u dostawców (migracja 161),
 *  - todo: nierozliczone wpływy i wydatki (bez przelewów między rachunkami firmy),
 *  - transfers: przelewy własne i przeksięgowania VAT między rachunkami firmy,
 *  - uncovered: operacje bez pokrycia w fakturach (bez ZUS, podatków, wynagrodzeń, opłat bankowych…),
 *  - przy wpływach propozycje faktur sprzedaży, przy wydatkach — faktur zakupowych z KSeF.
 */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams
  const companyId = p.get('company_id')
  const g = await guardCompany(companyId, undefined, 'bank')
  if (g.error) return g.error
  const status = p.get('status') ?? 'todo'
  const supabase = createServiceRoleClient()
  // Księgowa: tylko operacje z rachunków udostępnionych przez właściciela (w JDG domyślnie żadnych)
  const vis = await bankVisibility(companyId!, g.access)
  const account = p.get('bank_account_id')
  const importId = p.get('import_id')
  // Kolumny przelewów własnych z migracji 025; bez niej lista działa jak dotąd
  const BASE =
    'id, company_id, bank_account_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, status, matched_amount'
  const query = (cols: string, withTransfers: boolean, countOnly = false) => {
    let q = filterTxQuery(
      supabase
        .from('bank_transactions')
        .select(cols, countOnly ? { count: 'exact', head: true } : undefined)
        .eq('company_id', companyId!),
      vis,
    ).order('booking_date', { ascending: false })
    if (status === 'todo' || status === 'uncovered') q = q.eq('status', 'new')
    else if (status === 'outgoing' || status === 'tax') q = q.lt('amount', 0)
    else if (status === 'matched' || status === 'ignored') q = q.eq('status', status)
    if (withTransfers) {
      if (status === 'transfers') q = q.in('transfer_kind', ['own', 'vat'])
      else if (status === 'todo' || status === 'uncovered' || status === 'outgoing' || status === 'tax')
        q = q.or('transfer_kind.is.null,transfer_kind.eq.none')
    }
    if (status === 'prepaid') q = q.not('prepaid_account_id', 'is', null)
    if (account) q = q.eq('bank_account_id', account)
    if (importId) q = q.eq('import_id', importId)
    return q
  }
  // „Bez pokrycia” i „ZUS i podatki” wybieramy w kodzie, więc z całości: z samych najnowszych starsze by zniknęły
  const limit = listLimit(p.get('limit'), 300)
  const picked = status === 'uncovered' || status === 'tax'
  const run = (cols: string, withTransfers: boolean) =>
    firstRows<unknown>(query(cols, withTransfers), picked ? 200_000 : limit)
  let hasTransfers = true
  let res = await run(`${BASE}, transfer_kind, transfer_manual, counter_account_id, paired_tx_id`, true)
  if (res.error && status === 'prepaid')
    return NextResponse.json({ transactions: [], todo: 0, uncovered: 0, transfers: 0 })
  if (res.error && /transfer_kind|transfer_manual|counter_account_id|paired_tx_id/.test(res.error.message)) {
    hasTransfers = false
    if (status === 'transfers') return NextResponse.json({ transactions: [], todo: 0, uncovered: 0, transfers: 0 })
    res = await run(BASE, false)
  }
  const { data, error } = res
  if (error) return dbError(error.message)
  let rows = ((data ?? []) as unknown as (BankTx & { transfer_kind?: string | null })[]).map(r => ({
    ...r,
    amount: Number(r.amount),
    matched_amount: Number(r.matched_amount),
  }))
  if (status === 'uncovered') rows = rows.filter(isUncovered)
  if (status === 'tax') rows = rows.filter(r => taxTxKind(r) && r.status !== 'ignored')
  let total = rows.length
  if (picked) rows = rows.slice(0, limit)
  else if (res.more) {
    const { count } = await query('id', hasTransfers, true)
    total = count ?? rows.length
  }

  // Konta przedpłatowe u dostawców (migracja 161): zasilenia i podpowiedzi „to wygląda na zasilenie”
  const prepaidOf = new Map<string, string>()
  const accounts = await prepaidAccounts(companyId!).catch(() => [])
  if (accounts.length && rows.some(r => r.amount < 0)) {
    const outIds = rows.filter(r => r.amount < 0).map(r => r.id)
    for (let i = 0; i < outIds.length; i += 300) {
      const { data: pre } = await supabase
        .from('bank_transactions')
        .select('id, prepaid_account_id')
        .in('id', outIds.slice(i, i + 300))
        .not('prepaid_account_id', 'is', null)
      for (const r of pre ?? []) prepaidOf.set(r.id as string, r.prepaid_account_id as string)
    }
  }
  const accName = new Map(accounts.map(a => [a.id, a.seller_name]))
  const prepaidFields = (r: (typeof rows)[number]) => {
    const pre = prepaidOf.get(r.id)
    if (pre) return { prepaid: { account_id: pre, seller_name: accName.get(pre) ?? null } }
    if (r.amount >= 0 || r.status !== 'new' || r.matched_amount > 0.005) return {}
    const hit = accountForTx(r, accounts)
    if (hit)
      return {
        prepaid_suggest: { account_id: hit.account.id, seller_name: hit.account.seller_name, reason: hit.reason },
      }
    return looksLikeTopUp(r)
      ? {
          prepaid_suggest: {
            account_id: null,
            seller_name: null,
            reason: 'призначення платежу як при поповненні або передоплаті',
          },
        }
      : {}
  }

  // Liczniki zakładek: nierozliczone, bez pokrycia i przelewy własne.
  // Supabase zwraca najwyżej 1000 wierszy na zapytanie, więc pobieramy stronami (stała kolejność po id),
  // a przelewy własne odfiltrowujemy już w bazie. Inaczej liczniki liczyły przypadkowy wycinek i skakały.
  const isTr = (k: unknown) => k === 'own' || k === 'vat'
  type OpenRow = {
    amount: number
    matched_amount: number
    status: string
    title: string | null
    counterparty_name: string | null
  }
  const openRows: (OpenRow & { id: string })[] = []
  const PAGE = 1000
  // Strony po kluczu (id większe od ostatniego), nie przez OFFSET: przy 25 tys. otwartych operacji każda kolejna strona
  // czytała od nowa wszystkie poprzednie (indeks bank_transactions_new_company_id_idx, migracja 539)
  let afterId: string | null = null
  while (openRows.length < 50000) {
    let oq = filterTxQuery(
      supabase
        .from('bank_transactions')
        .select('id, amount, matched_amount, status, title, counterparty_name')
        .eq('company_id', companyId!),
      vis,
    ).eq('status', 'new')
    if (hasTransfers) oq = oq.or('transfer_kind.is.null,transfer_kind.eq.none')
    if (afterId) oq = oq.gt('id', afterId)
    const { data: page, error: pageErr } = await oq.order('id', { ascending: true }).limit(PAGE)
    // Błąd = komunikat, a nie zaniżona liczba operacji do rozliczenia (audyt A-10)
    if (pageErr) return dbError(pageErr.message)
    for (const r of (page ?? []) as unknown as (OpenRow & { id: string })[]) {
      openRows.push({ ...r, amount: Number(r.amount), matched_amount: Number(r.matched_amount) })
    }
    if (!page || page.length < PAGE) break
    afterId = openRows[openRows.length - 1].id
  }
  const todo = openRows.length
  const uncovered = openRows.filter(isUncovered).length
  let transfers = 0
  if (hasTransfers) {
    const { count } = await filterTxQuery(
      supabase.from('bank_transactions').select('id', { count: 'exact', head: true }).eq('company_id', companyId!),
      vis,
    ).in('transfer_kind', ['own', 'vat'])
    transfers = count ?? 0
  }

  // Propozycje dla nierozliczonych wpływów
  const needs = rows.filter(
    r => r.amount > 0 && r.amount - r.matched_amount > 0.005 && r.status !== 'ignored' && !isTr(r.transfer_kind),
  )
  const invoices = needs.length ? await openInvoices(companyId!) : []
  const needsOut = rows.filter(
    r =>
      r.amount < 0 &&
      Math.abs(r.amount) - r.matched_amount > 0.005 &&
      r.status !== 'ignored' &&
      !isTr(r.transfer_kind) &&
      !prepaidOf.has(r.id),
  )
  const [purchases, refunds] = needsOut.length
    ? await Promise.all([openPurchaseInvoices(companyId!), refundTargets(companyId!)])
    : [[], []]
  // Jedna płatność Allegro za kilka faktur od różnych sprzedawców: propozycja całego zestawu
  const groups = new Map(
    needsOut.some(isMarketplaceTx)
      ? (await marketplaceGroups(companyId!, vis, purchases).catch(() => [])).map(x => [x.tx.id, x.parts] as const)
      : [],
  )
  const outCandidates = (r: (typeof rows)[number]) => {
    const ranked = rankPurchaseCandidates(r, purchases)
    const pool = marketplacePool(r, purchases, new Set(ranked.map(c => c.id)))
    return [...ranked, ...rankRefunds(r, refunds), ...pool].sort((a, b) => b.score - a.score)
  }
  const withCandidates = rows.map(r => ({
    ...r,
    no_invoice_reason: noInvoiceReason(r),
    ...prepaidFields(r),
    ...(needs.includes(r) ? { candidates: rankCandidates(r, invoices) } : {}),
    ...(needsOut.includes(r)
      ? {
          candidates: outCandidates(r),
          ...(groups.has(r.id) ? { group: groups.get(r.id) } : {}),
        }
      : {}),
  }))

  // Przy rozliczonych: na jakie faktury poszła wpłata
  const matchedIds = rows.filter(r => r.matched_amount > 0).map(r => r.id)
  let payments: Record<
    string,
    {
      invoice_id: string | null
      ksef_invoice_id: string | null
      amount: number
      number?: string | null
      party?: string | null
      purchase?: boolean
      split_payment?: boolean
    }[]
  > = {}
  if (matchedIds.length) {
    const pays = await byIds(matchedIds, part =>
      supabase
        .from('sales_invoice_payments')
        .select(
          'bank_transaction_id, invoice_id, ksef_invoice_id, amount, sales_invoices(number), ksef_imported_invoices(invoice_number)',
        )
        .in('bank_transaction_id', part),
    )
    payments = {}
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const pRow of pays as any[]) {
      const list = (payments[pRow.bank_transaction_id] ??= [])
      list.push({
        invoice_id: pRow.invoice_id,
        ksef_invoice_id: pRow.ksef_invoice_id,
        amount: Number(pRow.amount),
        number: pRow.sales_invoices?.number ?? pRow.ksef_imported_invoices?.invoice_number ?? null,
      })
    }
  }
  const outIds = rows.filter(r => r.matched_amount > 0 && r.amount < 0).map(r => r.id)
  if (outIds.length) {
    // Tabela z migracji 019; bez niej po prostu nie pokazujemy powiązań
    const pp = await byIds(outIds, part =>
      supabase
        .from('purchase_invoice_payments')
        .select(
          'bank_transaction_id, ksef_invoice_id, amount, split_payment, ksef_imported_invoices(invoice_number, seller_name, company_id)',
        )
        .in('bank_transaction_id', part)
        .eq('company_id', companyId!),
    )
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const pRow of pp as any[]) {
      ;(payments[pRow.bank_transaction_id] ??= []).push({
        invoice_id: null,
        ksef_invoice_id: pRow.ksef_invoice_id,
        amount: Number(pRow.amount),
        number: pRow.ksef_imported_invoices?.invoice_number ?? null,
        party: pRow.ksef_imported_invoices?.seller_name ?? null,
        purchase: true,
        split_payment: !!pRow.split_payment,
      })
    }
  }
  // Znaczek „dopasowane automatycznie” (migracja UA 216; bez niej znaczka nie ma)
  const autoMatched = new Set<string>()
  if (matchedIds.length) {
    for (let i = 0; i < matchedIds.length; i += 300) {
      const { data: am, error: amErr } = await supabase
        .from('bank_transactions')
        .select('id')
        .in('id', matchedIds.slice(i, i + 300))
        .not('auto_matched_at', 'is', null)
      if (amErr) break
      for (const r of am ?? []) autoMatched.add(r.id as string)
    }
  }
  // Przelewy do US/ZUS: zobowiązanie od księgowej, na które poszły, albo flaga „brak informacji od księgowej”
  const taxIds = rows.filter(r => taxTxKind(r) && r.transfer_kind !== 'own' && r.transfer_kind !== 'vat').map(r => r.id)
  const taxInfo: Record<
    string,
    {
      obligation_id: string
      tax_type: string
      month: string
      amount: number
      paid_amount: number
      state: string
      paid_here: number
      settled?: boolean
    } | null
  > = {}
  if (taxIds.length) {
    // Tabela z migracji 024; bez niej nie pokazujemy powiązań
    const tp = await byIds(taxIds, part =>
      supabase
        .from('tax_obligation_payments')
        .select('bank_transaction_id, amount, tax_obligations(id, tax_type, month, amount, paid_amount)')
        .in('bank_transaction_id', part)
        .eq('company_id', companyId!),
    )
    for (const id of taxIds) taxInfo[id] = null
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const t of tp as any[]) {
      const o = t.tax_obligations
      if (!o) continue
      taxInfo[t.bank_transaction_id] = {
        obligation_id: o.id,
        tax_type: o.tax_type,
        month: o.month,
        amount: Number(o.amount),
        paid_amount: Number(o.paid_amount || 0),
        state: paymentState(Number(o.amount), Number(o.paid_amount || 0)),
        paid_here: Number(t.amount),
      }
    }
    const months = [
      ...new Set(
        Object.values(taxInfo)
          .filter(Boolean)
          .map(t => t!.month),
      ),
    ]
    const settled = await settledPeriods(companyId!, months)
    for (const t of Object.values(taxInfo)) if (t) t.settled = settled.has(t.month)
  }
  // Dokumenty (paragony, polisy, faktury ze zdjęć…) podpięte do operacji w Moich dokumentach
  const docs: Record<
    string,
    {
      id: string
      document_type: string | null
      name: string | null
      counterparty: string | null
      amount: number | null
    }[]
  > = {}
  if (rows.length) {
    const ds = await byIds(
      rows.map(r => r.id),
      part =>
        supabase
          .from('documents')
          .select('id, bank_transaction_id, document_type, original_file_name, file_name, counterparty, amount')
          .eq('company_id', companyId!)
          .in('bank_transaction_id', part),
    )
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const d of ds as any[]) {
      ;(docs[d.bank_transaction_id] ??= []).push({
        id: d.id,
        document_type: d.document_type,
        name: d.original_file_name ?? d.file_name ?? null,
        counterparty: d.counterparty ?? null,
        amount: d.amount === null ? null : Number(d.amount),
      })
    }
  }
  return NextResponse.json({
    transactions: withCandidates.map(r => ({
      ...r,
      auto_matched: autoMatched.has(r.id),
      payments: payments[r.id] ?? [],
      docs: docs[r.id] ?? [],
      ...(r.id in taxInfo ? { tax: taxInfo[r.id] } : {}),
    })),
    // Ile operacji pasuje do zakładki (lista pokazuje najnowsze i „Wczytaj starsze”)
    total,
    todo,
    uncovered,
    transfers,
    hidden_from_accountant: vis.restricted ? vis.hiddenIds.length : 0,
    accountant_default: vis.restricted ? vis.byDefault : null,
    // Księgowa: rachunki, które może wybrać na górze strony (reszta ukryta przez właściciela)
    visible_account_ids: vis.restricted ? vis.visibleIds : null,
  })
}

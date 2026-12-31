import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError, canSeeBankBalance } from '@/lib/invoicing/api-guard'
import {
  balanceChecks,
  diagnoseBalance,
  mirrorEstimate,
  openingOf,
  type BankBalance,
  type Opening,
} from '@/lib/bank/balance-check'
import {
  checkAccount,
  counterpartyAccountProblem,
  splitPayment,
  vatFromTitle,
  type Breakdown,
} from '@/lib/bank/accounts'
import { companyAccounts, loadTxs, syncCompanyAccounts } from '@/lib/bank/own-accounts'
import { noInvoiceReason } from '@/lib/bank/purchase-rank'
import { accountantSeesByDefault, bankVisibility } from '@/lib/bank/accountant-visibility'
import { recentSyncChecks } from '@/lib/enable-banking/server'
import { lastAgreed, type SyncCheck } from '@/lib/enable-banking/verify'
import { isTeamAdminRole } from '@/lib/team'
import { round2 } from '@/lib/utils'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/invoicing/bank/accounts?company_id — rachunki firmy z podsumowaniem i przepływy między nimi.
 * Przy okazji odświeża wykryte rachunki i oznaczenia przelewów własnych (syncCompanyAccounts).
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'bank')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  let sync: Awaited<ReturnType<typeof syncCompanyAccounts>>
  try {
    sync = await syncCompanyAccounts(companyId!)
  } catch (e) {
    return dbError((e as Error).message)
  }
  if (sync.skipped) {
    return NextResponse.json(
      { error: 'Brak kolumn rachunków w bazie. Uruchom w Supabase skrypt scripts/025-rachunki-bankowe.sql.' },
      { status: 503 },
    )
  }
  const [allAccounts, allTxs, imports, seeBalance, vis] = await Promise.all([
    companyAccounts(supabase, companyId!),
    // Bez zmian w oznaczeniach operacje wczytane przed chwilą są aktualne – nie pobieramy ich drugi raz
    sync.txs ?? loadTxs(supabase, companyId!),
    allRows(supabase.from('bank_imports').select('bank_account_id, created_at, date_to').eq('company_id', companyId!)),
    canSeeBankBalance(companyId),
    bankVisibility(companyId!, g.access),
  ])
  // Księgowa: tylko rachunki udostępnione przez właściciela (u ФОП domyślnie żadne) – reszta nie wychodzi z serwera
  const accounts = allAccounts.filter(a => vis.sees(a.id))
  const txs = vis.restricted ? allTxs.filter(t => vis.sees(t.bank_account_id)) : allTxs
  const byDefault = vis.restricted ? vis.byDefault : null
  const canShare = g.access.isSuperAdmin || isTeamAdminRole(g.access.role)
  // Kontrola salda: saldo z połączenia z bankiem wobec sumy operacji w MiSK (bez tabeli połączeń – pomijamy)
  let checks: ReturnType<typeof balanceChecks> = new Map()
  let syncChecks: SyncCheck[] = []
  if (seeBalance) {
    const { data: balAll } = await supabase
      .from('bank_connection_accounts')
      .select('*')
      .eq('company_id', companyId!)
      .not('bank_account_id', 'is', null)
      .not('balance_amount', 'is', null)
      .order('balance_at', { ascending: false })
    const bal = (balAll ?? []).filter((b: { bank_account_id: string | null }) => vis.sees(b.bank_account_id))
    const openings = new Map<string, Opening>()
    for (const a of accounts) {
      const o = openingOf(a as Parameters<typeof openingOf>[0])
      if (o) openings.set(a.id, o)
    }
    checks = balanceChecks(txs, (bal ?? []) as BankBalance[], openings)
    if ([...checks.values()].some(c => Math.abs(c.diff) >= 0.005))
      syncChecks = await recentSyncChecks(supabase, companyId!).catch(() => [])
  }

  // Netto / VAT / brutto z faktur, z którymi rozliczono operacje (sprzedaż, KSeF, zakupy)
  const paid = await invoiceBreakdowns(
    supabase,
    txs.filter(t => (t.matched_amount ?? 0) > 0).map(t => t.id),
  )

  const stats = new Map<string, Stats>()
  const st = (id: string) => {
    let s = stats.get(id)
    if (!s) stats.set(id, (s = emptyStats()))
    return s
  }
  const yearStats = new Map<string, Record<string, Stats>>()
  const yst = (id: string, year: string) => {
    let m = yearStats.get(id)
    if (!m) yearStats.set(id, (m = {}))
    return (m[year] ??= emptyStats())
  }
  const isTr = (k: string | null) => k === 'own' || k === 'vat'
  let invalidCounterparty = 0
  for (const t of txs) {
    if (counterpartyAccountProblem(t.counterparty_account, { bankFee: noInvoiceReason(t) === 'opłata bankowa' }))
      invalidCounterparty++
    if (!t.bank_account_id) continue
    // Łącznie i osobno w roku daty księgowania (wybór roku na karcie rachunku)
    const year = String(t.booking_date).slice(0, 4)
    for (const s of [st(t.bank_account_id), yst(t.bank_account_id, year)]) {
      s.count++
      if (!s.first || t.booking_date < s.first) s.first = t.booking_date
      if (!s.last || t.booking_date > s.last) s.last = t.booking_date
      if (isTr(t.transfer_kind)) {
        if (t.amount > 0) s.transfersIn = round2(s.transfersIn + t.amount)
        else s.transfersOut = round2(s.transfersOut - t.amount)
      } else {
        if (t.amount > 0) s.inflow = round2(s.inflow + t.amount)
        else s.outflow = round2(s.outflow - t.amount)
        addBreakdown(t.amount > 0 ? s.inBreak : s.outBreak, t.amount, t.title, paid.get(t.id) ?? [])
      }
    }
  }
  for (const i of imports.data ?? []) {
    if (!i.bank_account_id || !vis.sees(i.bank_account_id)) continue
    const s = st(i.bank_account_id)
    s.imports++
    if (!s.lastImport || i.created_at > s.lastImport) s.lastImport = i.created_at
  }

  // Przepływy: para pokazana raz (strona wydatku), operacje bez pary osobno
  const byId = new Map(txs.map(t => [t.id, t]))
  const flows = txs
    .filter(
      t =>
        isTr(t.transfer_kind) && !(t.paired_tx_id && t.amount > 0 && byId.get(t.paired_tx_id)?.paired_tx_id === t.id),
    )
    .map(t => {
      const out = t.amount < 0
      const pair = t.paired_tx_id ? byId.get(t.paired_tx_id) : undefined
      return {
        id: t.id,
        paired_tx_id: pair?.id ?? null,
        kind: t.transfer_kind,
        manual: t.transfer_manual,
        date: t.booking_date,
        pair_date: pair?.booking_date ?? null,
        amount: Math.abs(t.amount),
        currency: t.currency,
        from_account_id: out ? t.bank_account_id : t.counter_account_id,
        to_account_id: out ? t.counter_account_id : t.bank_account_id,
        /** po której stronie brakuje wyciągu (operacja widoczna tylko na jednym rachunku) */
        missing_side: pair ? null : out ? 'to' : 'from',
        title: t.title,
      }
    })
    .sort((a, b) => b.date.localeCompare(a.date))

  return NextResponse.json({
    accounts: accounts.map(a => ({
      ...a,
      check: checkAccount(a.account_number),
      stats: stats.get(a.id) ?? emptyStats(),
      years: yearStats.get(a.id) ?? {},
      balance_check: (() => {
        const c = checks.get(a.id)
        // Różnica salda: od razu szukamy przyczyny (duplikaty, brak historii, luki, blokady kart)
        return c ? { ...c, ...diagnoseBalance(txs, c, a.id, lastAgreed(syncChecks, a.id)) } : null
      })(),
      // Bez salda z banku (np. rachunek VAT w PKO): saldo wyliczone z wyciągów i przeksięgowań z rachunku głównego
      mirror_estimate: a.kind === 'vat' && !checks.has(a.id) && seeBalance ? mirrorEstimate(txs, a.id) : null,
      // Pokaż księgowej ten rachunek: ustawienie widzi i zmienia tylko właściciel / administrator
      ...(canShare
        ? { accountant_access: (a as { accountant_access?: boolean | null }).accountant_access ?? null }
        : {}),
    })),
    // Właściciel: domyślne ustawienie firmy dla nowych rachunków (forma firmy); księgowa: ile rachunków ukryto
    can_share_with_accountant: canShare,
    accountant_default: canShare ? await defaultFor(supabase, companyId!) : byDefault,
    hidden_from_accountant: vis.restricted ? vis.hiddenIds.length : 0,
    flows: flows.slice(0, 500),
    flow_count: flows.length,
    unassigned: txs.filter(t => !t.bank_account_id).length,
    invalid_counterparty: invalidCounterparty,
    detected: sync.detected.map(a => a.id),
  })
}

interface Split extends Breakdown {
  /** kwota bez rozbicia: operacja bez faktury i bez kwoty VAT w tytule */
  unsplit: number
  /** część rozbita na podstawie kwoty VAT z tytułu przelewu (płatność podzielona), a nie faktury */
  fromTitle: number
}
interface Stats {
  count: number
  inflow: number
  outflow: number
  transfersIn: number
  transfersOut: number
  first: string | null
  last: string | null
  imports: number
  lastImport: string | null
  inBreak: Split
  outBreak: Split
}
const emptySplit = (): Split => ({ net: 0, vat: 0, gross: 0, unsplit: 0, fromTitle: 0 })
const emptyStats = (): Stats => ({
  count: 0,
  inflow: 0,
  outflow: 0,
  transfersIn: 0,
  transfersOut: 0,
  first: null,
  last: null,
  imports: 0,
  lastImport: null,
  inBreak: emptySplit(),
  outBreak: emptySplit(),
})

/** Dolicza operację: część rozliczona fakturami wg faktur, reszta wg kwoty VAT z tytułu albo „bez rozbicia”. */
function addBreakdown(acc: Split, amount: number, title: string | null, parts: Breakdown[]) {
  const total = round2(Math.abs(amount))
  let covered = 0
  for (const b of parts) {
    const g = Math.min(b.gross, round2(total - covered))
    if (g <= 0) break
    const scale = b.gross > 0 ? g / b.gross : 0
    const vat = round2(b.vat * scale)
    acc.vat = round2(acc.vat + vat)
    acc.net = round2(acc.net + g - vat)
    acc.gross = round2(acc.gross + g)
    covered = round2(covered + g)
  }
  const rest = round2(total - covered)
  if (rest <= 0.005) return
  const vat = covered === 0 ? vatFromTitle(title) : null
  if (vat !== null && vat < rest) {
    acc.vat = round2(acc.vat + vat)
    acc.net = round2(acc.net + rest - vat)
    acc.gross = round2(acc.gross + rest)
    acc.fromTitle = round2(acc.fromTitle + rest)
  } else acc.unsplit = round2(acc.unsplit + rest)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

/** Ustawienie domyślne „księgowa widzi rachunki” dla tej firmy (pełna księgowość – tak, JDG – nie). */
async function defaultFor(supabase: Db, companyId: string): Promise<boolean> {
  const { data } = await supabase.from('companies').select('*').eq('id', companyId).maybeSingle()
  return accountantSeesByDefault(data)
}
const num = (v: unknown) => Number(v ?? 0) || 0

/** Rozbicie zapłat na netto i VAT wg faktur, po operacjach z wyciągu. Tabele bez migracji pomijamy. */
async function invoiceBreakdowns(supabase: Db, ids: string[]): Promise<Map<string, Breakdown[]>> {
  const out = new Map<string, Breakdown[]>()
  const push = (id: string, b: Breakdown) => (out.get(id) ?? out.set(id, []).get(id)!).push(b)
  for (let i = 0; i < ids.length; i += 300) {
    const chunk = ids.slice(i, i + 300)
    const [sales, purchases] = await Promise.all([
      allRows(
        supabase
          .from('sales_invoice_payments')
          .select(
            'bank_transaction_id, amount, sales_invoices(net_total, vat_total, gross_total), ksef_imported_invoices(net_amount, vat_amount, gross_amount)',
          )
          .in('bank_transaction_id', chunk),
      ),
      allRows(
        supabase
          .from('purchase_invoice_payments')
          .select(
            'bank_transaction_id, amount, split_payment, ksef_imported_invoices(net_amount, vat_amount, gross_amount)',
          )
          .in('bank_transaction_id', chunk),
      ),
    ])
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const r of (sales.data ?? []) as any[]) {
      const inv = r.sales_invoices
        ? {
            net: num(r.sales_invoices.net_total),
            vat: num(r.sales_invoices.vat_total),
            gross: num(r.sales_invoices.gross_total),
          }
        : r.ksef_imported_invoices
          ? {
              net: num(r.ksef_imported_invoices.net_amount),
              vat: num(r.ksef_imported_invoices.vat_amount),
              gross: num(r.ksef_imported_invoices.gross_amount),
            }
          : null
      if (inv) push(r.bank_transaction_id, splitPayment(num(r.amount), inv))
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const r of (purchases.data ?? []) as any[]) {
      const k = r.ksef_imported_invoices
      if (k)
        push(
          r.bank_transaction_id,
          splitPayment(
            num(r.amount),
            { net: num(k.net_amount), vat: num(k.vat_amount), gross: num(k.gross_amount) },
            { splitPayment: !!r.split_payment },
          ),
        )
    }
  }
  return out
}

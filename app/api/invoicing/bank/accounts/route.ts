import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { checkAccount } from '@/lib/bank/accounts'
import { companyAccounts, loadTxs, syncCompanyAccounts } from '@/lib/bank/own-accounts'
import { round2 } from '@/lib/bank/text'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/invoicing/bank/accounts?company_id — rachunki firmy z podsumowaniem i przepływy między nimi.
 * Przy okazji odświeża wykryte rachunki i oznaczenia przelewów własnych (syncCompanyAccounts).
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'finance')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  let sync: Awaited<ReturnType<typeof syncCompanyAccounts>>
  try {
    sync = await syncCompanyAccounts(companyId!)
  } catch (e) {
    return dbError((e as Error).message)
  }
  if (sync.skipped) {
    return NextResponse.json({ error: 'Brak kolumn rachunków w bazie. Uruchom w Supabase skrypt scripts/025-rachunki-bankowe.sql.' }, { status: 503 })
  }
  const [accounts, txs, imports] = await Promise.all([
    companyAccounts(supabase, companyId!),
    loadTxs(supabase, companyId!),
    supabase.from('bank_imports').select('bank_account_id, created_at, date_to').eq('company_id', companyId!).limit(5000),
  ])

  const stats = new Map<string, { count: number; inflow: number; outflow: number; transfersIn: number; transfersOut: number; first: string | null; last: string | null; imports: number; lastImport: string | null }>()
  const st = (id: string) => {
    let s = stats.get(id)
    if (!s) stats.set(id, (s = { count: 0, inflow: 0, outflow: 0, transfersIn: 0, transfersOut: 0, first: null, last: null, imports: 0, lastImport: null }))
    return s
  }
  const isTr = (k: string | null) => k === 'own' || k === 'vat'
  let invalidCounterparty = 0
  for (const t of txs) {
    if (t.counterparty_account && !checkAccount(t.counterparty_account).valid) invalidCounterparty++
    if (!t.bank_account_id) continue
    const s = st(t.bank_account_id)
    s.count++
    if (!s.first || t.booking_date < s.first) s.first = t.booking_date
    if (!s.last || t.booking_date > s.last) s.last = t.booking_date
    if (isTr(t.transfer_kind)) {
      if (t.amount > 0) s.transfersIn = round2(s.transfersIn + t.amount)
      else s.transfersOut = round2(s.transfersOut - t.amount)
    } else if (t.amount > 0) s.inflow = round2(s.inflow + t.amount)
    else s.outflow = round2(s.outflow - t.amount)
  }
  for (const i of imports.data ?? []) {
    if (!i.bank_account_id) continue
    const s = st(i.bank_account_id)
    s.imports++
    if (!s.lastImport || i.created_at > s.lastImport) s.lastImport = i.created_at
  }

  // Przepływy: para pokazana raz (strona wydatku), operacje bez pary osobno
  const byId = new Map(txs.map(t => [t.id, t]))
  const flows = txs
    .filter(t => isTr(t.transfer_kind) && !(t.paired_tx_id && t.amount > 0 && byId.get(t.paired_tx_id)?.paired_tx_id === t.id))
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
      stats: stats.get(a.id) ?? { count: 0, inflow: 0, outflow: 0, transfersIn: 0, transfersOut: 0, first: null, last: null, imports: 0, lastImport: null },
    })),
    flows: flows.slice(0, 500),
    flow_count: flows.length,
    unassigned: txs.filter(t => !t.bank_account_id).length,
    invalid_counterparty: invalidCounterparty,
    detected: sync.detected.map(a => a.id),
  })
}

import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { BS_POSITIONS, PL_POSITIONS, synthetic } from './chart'

/**
 * Obroty i salda kont, księga główna, bilans i RZiS z zapisów pełnej księgowości.
 * Bierzemy zapisy zaksięgowane (opcjonalnie także bufor) z roku obrotowego.
 */

export interface GlAccountRow {
  number: string
  name: string
  type: string
  bs_position: string | null
  bs_position_credit: string | null
  pl_position: string | null
  settlement: boolean
}

export interface TurnoverRow {
  number: string
  name: string
  boWn: number
  boMa: number
  periodWn: number
  periodMa: number
  cumWn: number
  cumMa: number
  saldoWn: number
  saldoMa: number
}

export interface LedgerLine {
  entry_id: string
  entry_no: number | null
  journal: string
  doc_number: string
  booking_date: string
  description: string
  status: string
  account_number: string
  side: 'Wn' | 'Ma'
  amount: number
  counterparty_nip: string | null
  counterparty_name: string | null
  settlement_doc: string | null
  due_date: string | null
}

const r2 = (n: number) => Math.round(n * 100) / 100

export async function loadAccounts(companyId: string): Promise<{ accounts: GlAccountRow[]; ready: boolean }> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.from('gl_accounts').select('number, name, type, bs_position, bs_position_credit, pl_position, settlement').eq('company_id', companyId).eq('is_active', true).order('number')
  if (isMissingTable(error)) return { accounts: [], ready: false }
  if (error) throw new Error(error.message)
  return { accounts: (data ?? []) as GlAccountRow[], ready: true }
}

/** Wszystkie zapisy roku (z buforem albo bez) — do 50 000 wierszy. */
export async function loadLines(companyId: string, year: number, opts: { includeBuffer?: boolean; account?: string; to?: string } = {}): Promise<LedgerLine[]> {
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('gl_entries')
    .select('id, entry_no, journal, doc_number, booking_date, description, status, gl_lines(account_number, side, amount, counterparty_nip, counterparty_name, settlement_doc, due_date)')
    .eq('company_id', companyId)
    .eq('year', year)
    .order('booking_date')
    .order('entry_no', { nullsFirst: false })
    .limit(20_000)
  if (!opts.includeBuffer) q = q.eq('status', 'posted')
  if (opts.to) q = q.lte('booking_date', opts.to)
  const { data, error } = await q
  if (isMissingTable(error)) return []
  if (error) throw new Error(error.message)
  const out: LedgerLine[] = []
  for (const e of data ?? []) {
    for (const l of (e.gl_lines ?? []) as Record<string, unknown>[]) {
      const acc = String(l.account_number)
      if (opts.account && acc !== opts.account && !acc.startsWith(opts.account + '-')) continue
      out.push({
        entry_id: e.id,
        entry_no: e.entry_no,
        journal: e.journal,
        doc_number: e.doc_number,
        booking_date: e.booking_date,
        description: e.description,
        status: e.status,
        account_number: acc,
        side: l.side as 'Wn' | 'Ma',
        amount: Number(l.amount) || 0,
        counterparty_nip: (l.counterparty_nip as string) || null,
        counterparty_name: (l.counterparty_name as string) || null,
        settlement_doc: (l.settlement_doc as string) || null,
        due_date: (l.due_date as string) || null,
      })
    }
  }
  return out
}

/** Zestawienie obrotów i sald za okres [from, to] w roku (BO = zapisy dziennika BO). */
export function turnover(lines: (LedgerLine & { journal: string })[], accounts: GlAccountRow[], from: string, to: string, level: 'synthetic' | 'analytic' = 'synthetic'): TurnoverRow[] {
  const nameOf = new Map(accounts.map(a => [a.number, a.name]))
  const map = new Map<string, TurnoverRow>()
  for (const l of lines) {
    const key = level === 'synthetic' ? synthetic(l.account_number) : l.account_number
    if (!map.has(key)) map.set(key, { number: key, name: nameOf.get(key) ?? nameOf.get(synthetic(key)) ?? '', boWn: 0, boMa: 0, periodWn: 0, periodMa: 0, cumWn: 0, cumMa: 0, saldoWn: 0, saldoMa: 0 })
    const r = map.get(key)!
    if (l.booking_date > to) continue
    const wn = l.side === 'Wn' ? l.amount : 0
    const ma = l.side === 'Ma' ? l.amount : 0
    if (l.journal === 'BO') {
      r.boWn += wn
      r.boMa += ma
    } else if (l.booking_date >= from) {
      r.periodWn += wn
      r.periodMa += ma
    }
    r.cumWn += wn
    r.cumMa += ma
  }
  return [...map.values()]
    .map(r => {
      const s = r2(r.cumWn - r.cumMa)
      return { ...r, boWn: r2(r.boWn), boMa: r2(r.boMa), periodWn: r2(r.periodWn), periodMa: r2(r.periodMa), cumWn: r2(r.cumWn), cumMa: r2(r.cumMa), saldoWn: s > 0 ? s : 0, saldoMa: s < 0 ? -s : 0 }
    })
    .sort((a, b) => a.number.localeCompare(b.number, 'pl', { numeric: true }))
}

export interface Statements {
  pl: { key: string; label: string; value: number }[]
  revenue: number
  costs: number
  grossResult: number
  incomeTax: number
  netResult: number
  balance: { key: string; side: 'A' | 'P'; label: string; value: number }[]
  assets: number
  liabilities: number
  unmapped: string[]
}

/** Bilans i RZiS (wariant porównawczy) z sald kont analitycznych na dzień `to`. */
export function statements(lines: LedgerLine[], accounts: GlAccountRow[], to: string): Statements {
  const accBy = new Map(accounts.map(a => [a.number, a]))
  const find = (n: string) => accBy.get(n) ?? accBy.get(synthetic(n))
  const saldo = new Map<string, number>()
  for (const l of lines) {
    if (l.booking_date > to) continue
    saldo.set(l.account_number, (saldo.get(l.account_number) ?? 0) + (l.side === 'Wn' ? l.amount : -l.amount))
  }
  const pl = new Map<string, number>()
  const bs = new Map<string, number>()
  const unmapped = new Set<string>()
  // Rozrachunki: saldo liczymy per kontrahent, żeby należności i zobowiązania nie kompensowały się
  const settlementSaldo = new Map<string, number>()
  for (const l of lines) {
    if (l.booking_date > to) continue
    const a = find(l.account_number)
    if (!a?.settlement) continue
    const k = `${l.account_number}|${l.counterparty_nip || l.counterparty_name || ''}`
    settlementSaldo.set(k, (settlementSaldo.get(k) ?? 0) + (l.side === 'Wn' ? l.amount : -l.amount))
  }
  const addBs = (a: GlAccountRow, s: number) => {
    if (Math.abs(s) < 0.005) return
    const key = s > 0 ? a.bs_position : a.bs_position_credit || a.bs_position
    if (!key) return void unmapped.add(a.number)
    const pos = BS_POSITIONS.find(p => p.key === key)
    // aktywa: saldo Wn dodatnie; pasywa: saldo Ma dodatnie
    bs.set(key, (bs.get(key) ?? 0) + (pos?.side === 'P' ? -s : s))
  }
  for (const [number, s] of saldo) {
    const a = find(number)
    if (!a) {
      unmapped.add(number)
      continue
    }
    if (a.pl_position) {
      pl.set(a.pl_position, (pl.get(a.pl_position) ?? 0) + s)
      continue
    }
    if (a.settlement) continue
    addBs(a, s)
  }
  for (const [k, s] of settlementSaldo) {
    const a = find(k.split('|')[0])
    if (a) addBs(a, s)
  }
  const plRows = PL_POSITIONS.map(p => ({ key: p.key, label: p.label, value: r2(p.sign === 1 ? -(pl.get(p.key) ?? 0) : pl.get(p.key) ?? 0) }))
  const val = (k: string) => plRows.find(p => p.key === k)?.value ?? 0
  const revenue = r2(val('A.I') + val('A.IV') + val('D') + val('G'))
  const costs = r2(['B.I', 'B.II', 'B.III', 'B.IV', 'B.V', 'B.VI', 'B.VII', 'B.VIII', 'E', 'H'].reduce((s, k) => s + val(k), 0))
  const grossResult = r2(revenue - costs)
  const incomeTax = val('L')
  const netResult = r2(grossResult - incomeTax)
  // wynik bieżący do pasywów A.VII (jeśli nie przeksięgowano na 860)
  bs.set('PA.VII', (bs.get('PA.VII') ?? 0) + netResult)
  const balance = BS_POSITIONS.map(p => ({ ...p, value: r2(bs.get(p.key) ?? 0) }))
  return {
    pl: plRows,
    revenue,
    costs,
    grossResult,
    incomeTax,
    netResult,
    balance,
    assets: r2(balance.filter(b => b.side === 'A').reduce((s, b) => s + b.value, 0)),
    liabilities: r2(balance.filter(b => b.side === 'P').reduce((s, b) => s + b.value, 0)),
    unmapped: [...unmapped],
  }
}

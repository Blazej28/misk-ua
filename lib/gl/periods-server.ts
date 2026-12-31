import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { loadAssets, monthlyBookTax } from '@/lib/assets/server'
import { synthetic } from './chart'
import { compareKsefBooks } from './ksef-diff'
import { loadKsefDiffInput } from './ksef-diff-server'
import { loadAccounts, turnover, type LedgerLine } from './ledger'
import { monthBoundsOf, runChecks, type CheckEntry, type CheckInput, type CheckResult } from './checks'
import { buildVatRegister } from '@/lib/jpk/vat-register'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { round2 } from '@/lib/utils'

/** Zamykanie miesięcy pełnej księgowości: statusy okresów, dane do kontroli, zestawienie do zamrożenia. */

export const PERIODS_SQL =
  'Zamykanie miesięcy zacznie działać po uruchomieniu skryptu SQL 187-ksiegi-okresy-kontrole.sql.'

export interface PeriodRow {
  period: string
  status: 'open' | 'closed'
  closed_at: string | null
  closed_by: string | null
  reopen_reason: string | null
  reopened_at: string | null
}

export async function loadPeriods(companyId: string, year: number): Promise<{ periods: PeriodRow[]; ready: boolean }> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('gl_periods')
    .select('period, status, closed_at, closed_by, reopen_reason, reopened_at')
    .eq('company_id', companyId)
    .like('period', `${year}-%`)
  if (isMissingTable(error)) return { periods: [], ready: false }
  if (error) throw new Error(error.message)
  return { periods: (data ?? []) as PeriodRow[], ready: true }
}

/** Zwraca komunikat, gdy miesiąc daty (YYYY-MM-DD) jest zamknięty. */
export async function periodClosedError(companyId: string, date: string): Promise<string | null> {
  const period = date.slice(0, 7)
  const { data, error } = await createServiceRoleClient()
    .from('gl_periods')
    .select('status')
    .eq('company_id', companyId)
    .eq('period', period)
    .maybeSingle()
  if (error) return null
  return data?.status === 'closed'
    ? `Miesiąc ${period} jest zamknięty. Otworzyć go może główna księgowa (zakładka „Zamknięcie miesięcy”).`
    : null
}

async function loadEntries(companyId: string, year: number): Promise<CheckEntry[]> {
  const supabase = createServiceRoleClient()
  const out: CheckEntry[] = []
  for (let page = 0; page < 20; page++) {
    const { data, error } = await supabase
      .from('gl_entries')
      .select(
        'id, company_id, year, entry_no, journal, doc_number, doc_date, booking_date, description, counterparty_nip, status, source_key, hash, prev_hash, gl_lines(account_number, side, amount, counterparty_nip, counterparty_name)',
      )
      .eq('company_id', companyId)
      .eq('year', year)
      .order('booking_date')
      .order('id')
      .range(page * 1000, page * 1000 + 999)
    if (error) throw new Error(error.message)
    for (const e of data ?? [])
      out.push({
        ...(e as unknown as CheckEntry),
        lines: ((e.gl_lines ?? []) as CheckEntry['lines']).map(l => ({ ...l, amount: Number(l.amount) })),
      })
    if ((data ?? []).length < 1000) break
  }
  return out
}

/** Salda na koniec roku po zamknięciu, w układzie bilansu otwarcia (wynik i konta RZiS → 820), po kontach syntetycznych. */
function closingBalances(entries: CheckEntry[], pl: (n: string) => boolean): Record<string, number> {
  const m: Record<string, number> = {}
  for (const e of entries) {
    if (e.status !== 'posted') continue
    for (const l of e.lines) {
      const s = synthetic(l.account_number)
      const key = pl(l.account_number) || s === '860' ? '820' : s
      m[key] = Math.round(((m[key] ?? 0) + (l.side === 'Wn' ? l.amount : -l.amount)) * 100) / 100
    }
  }
  for (const k of Object.keys(m)) if (Math.abs(m[k]) < 0.005) delete m[k]
  return m
}

/** Dowody bez zaksięgowanego storna (storno może mieć datę już w następnym roku). */
async function withoutReversal(companyId: string, entries: CheckEntry[]): Promise<CheckEntry[]> {
  if (!entries.length) return []
  const { data, error } = await rowsIn(
    entries.map(e => e.id),
    ids =>
      createServiceRoleClient()
        .from('gl_entries')
        .select('id, reversal_of')
        .eq('company_id', companyId)
        .eq('status', 'posted')
        .in('reversal_of', ids),
  )
  if (error) throw new Error(error.message)
  const reversed = new Set(data.map(r => r.reversal_of))
  return entries.filter(e => !reversed.has(e.id))
}

export async function runMonthChecks(
  companyId: string,
  month: string,
): Promise<{ checks: CheckResult[]; entries: CheckEntry[] }> {
  const supabase = createServiceRoleClient()
  const { year, m, from, to } = monthBoundsOf(month)
  const [{ accounts: accRows }, entries, prevEntries, { periods }] = await Promise.all([
    loadAccounts(companyId),
    loadEntries(companyId, year),
    loadEntries(companyId, year - 1),
    loadPeriods(companyId, year),
  ])
  const { data: accFull } = await allRows(
    supabase.from('gl_accounts').select('number, pl_position').eq('company_id', companyId),
  )
  const plSet = new Set((accFull ?? []).filter(a => a.pl_position).map(a => a.number))
  const isPl = (n: string) => plSet.has(n) || plSet.has(synthetic(n))

  // Wyciągi bankowe miesiąca (PLN)
  let bank: { inflow: number; outflow: number; count: number } | null = null
  {
    const { data, error } = await allRows(
      supabase
        .from('bank_transactions')
        .select('amount, currency, status')
        .eq('company_id', companyId)
        .gte('booking_date', from)
        .lte('booking_date', to),
    )
    if (!error && data?.length) {
      const pln = data.filter(t => (t.currency ?? 'UAH') === 'UAH' && t.status !== 'ignored')
      bank = {
        inflow: Math.round(pln.filter(t => Number(t.amount) > 0).reduce((s, t) => s + Number(t.amount), 0) * 100) / 100,
        outflow:
          Math.round(-pln.filter(t => Number(t.amount) < 0).reduce((s, t) => s + Number(t.amount), 0) * 100) / 100,
        count: pln.length,
      }
    }
  }

  // Faktury a dziennik (jak zakładka „Różnice z KSeF”)
  let ksefDiffs: number | null = null
  let orphans: CheckEntry[] = []
  try {
    const { proposals, booked, docs } = await loadKsefDiffInput(companyId, month)
    ksefDiffs = compareKsefBooks(proposals, [...booked.values()], docs).filter(r => r.kind !== 'ksef_rounding').length
    const expected = new Set(proposals.map(p => p.source_key))
    orphans = await withoutReversal(
      companyId,
      entries.filter(
        e =>
          e.status === 'posted' &&
          e.booking_date >= from &&
          e.booking_date <= to &&
          /^(sale|ksefs|ksefz):/.test(e.source_key ?? '') &&
          !expected.has(e.source_key!),
      ),
    )
  } catch {
    ksefDiffs = null
  }

  // Rejestr VAT miesiąca (te same kwoty co w JPK)
  let vat: CheckInput['vat'] = null
  try {
    const { data } = await supabase.from('companies').select('vat_payer').eq('id', companyId).maybeSingle()
    if (data && data.vat_payer !== false) {
      const register = await buildVatRegister(companyId, year, m)
      // Korekty złych długów księguje się ręcznie (PK), więc kontrola zna też kwoty bez nich
      const zd = [...register.sales, ...register.purchases].filter(r => r.source === 'zd')
      vat = {
        due: register.taxDue,
        deductible: register.taxDeductible,
        badDebtDue: round2(zd.reduce((s, r) => s + (r.k.K_16 ?? 0) + (r.k.K_18 ?? 0) + (r.k.K_20 ?? 0), 0)),
        badDebtDeductible: round2(zd.reduce((s, r) => s + (r.k.K_46 ?? 0) + (r.k.K_47 ?? 0), 0)),
      }
    }
  } catch {
    vat = null
  }

  // Amortyzacja wg ewidencji
  let depreciationDue: number | null = null
  try {
    const { assets } = await loadAssets(companyId)
    if (assets.length) depreciationDue = monthlyBookTax(assets, year)[m]?.book ?? 0
  } catch {
    depreciationDue = null
  }

  const periodMap: Record<string, string> = Object.fromEntries(periods.map(p => [p.period, p.status]))
  const checks = runChecks({
    month,
    accounts: accRows.map(a => ({ number: a.number, name: a.name, type: a.type, settlement: a.settlement })),
    entries,
    periods: periodMap,
    prevYearClosing: prevEntries.some(e => e.status === 'posted') ? closingBalances(prevEntries, isPl) : null,
    bank,
    ksefDiffs,
    orphans,
    vat,
    depreciationDue,
  })
  return { checks, entries }
}

/** Zestawienie obrotów i sald miesiąca (tylko zaksięgowane) do zamrożenia przy zamknięciu. */
export async function monthSnapshot(companyId: string, month: string, entries: CheckEntry[]) {
  const { accounts } = await loadAccounts(companyId)
  const { from, to } = monthBoundsOf(month)
  const lines: LedgerLine[] = entries
    .filter(e => e.status === 'posted' && e.booking_date <= to)
    .flatMap(e =>
      e.lines.map(l => ({
        entry_id: e.id,
        entry_no: e.entry_no,
        journal: e.journal,
        doc_number: e.doc_number,
        booking_date: e.booking_date,
        description: e.description,
        status: e.status,
        account_number: l.account_number,
        side: l.side,
        amount: l.amount,
        counterparty_nip: l.counterparty_nip ?? null,
        counterparty_name: l.counterparty_name ?? null,
        settlement_doc: null,
        due_date: null,
      })),
    )
  const rows = turnover(lines, accounts, from, to, 'analytic')
  const tot = (k: 'periodWn' | 'periodMa' | 'cumWn' | 'cumMa' | 'saldoWn' | 'saldoMa') =>
    Math.round(rows.reduce((s, r) => s + r[k], 0) * 100) / 100
  const monthEntries = entries.filter(e => e.status === 'posted' && e.booking_date >= from && e.booking_date <= to)
  return {
    rows,
    totals: {
      periodWn: tot('periodWn'),
      periodMa: tot('periodMa'),
      cumWn: tot('cumWn'),
      cumMa: tot('cumMa'),
      saldoWn: tot('saldoWn'),
      saldoMa: tot('saldoMa'),
      entries: monthEntries.length,
      lastEntryNo: Math.max(0, ...entries.filter(e => e.status === 'posted').map(e => e.entry_no ?? 0)),
      lastHash:
        [...entries]
          .filter(e => e.status === 'posted' && e.hash)
          .sort((a, b) => (b.entry_no ?? 0) - (a.entry_no ?? 0))[0]?.hash ?? null,
    },
  }
}

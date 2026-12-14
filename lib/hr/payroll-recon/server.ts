/**
 * Rozliczenie wypłat – dane z bazy: należne z list płac (payroll_entries) i rachunków z List obecności
 * (attendance_months), wypłaty z wyciągów (bank_transactions) i kasy (company_cash_entries),
 * wgrane wydruki konta 231 i oznaczenia osób. Dopasowanie: ./core.ts.
 */

import { createServiceRoleClient } from '@/lib/supabase/server'
import { computeRow } from '@/lib/hr/attendance/compute'
import { defaultIssueDate } from '@/lib/hr/attendance/calendar'
import type { MonthRow } from '@/lib/hr/attendance/rows'
import type { Worker } from '@/lib/hr/attendance/types'
import { loadPeople } from '@/lib/hr/person-overlap/server'
import { cleanAccount, nameMatches, normText, type HrPerson, type OutgoingTx } from '@/lib/hr/person-overlap/core'
import { round2, type ReconDue, type ReconPayment, type ReconPersonInput } from './core'
import { PR, type MarkStatus } from './texts'

type Sb = ReturnType<typeof createServiceRoleClient>
type Tx = OutgoingTx & { title?: string | null }

/** Rachunek, na który szły przelewy pod nazwiskami różnych osób (pośrednik) – nie przypisujemy go nikomu. */
function sharedAccounts(outgoing: Tx[]): Set<string> {
  const names = new Map<string, Set<string>>()
  for (const t of outgoing) {
    const acc = cleanAccount(t.counterparty_account)
    const name = normText(t.counterparty_name).split(' ').slice(0, 2).sort().join(' ')
    if (!acc || !name) continue
    names.set(acc, (names.get(acc) ?? new Set()).add(name))
  }
  return new Set([...names].filter(([, n]) => n.size > 1).map(([a]) => a))
}

/** Rachunki osoby: z kartoteki i z wyciągu (przelewy do odbiorcy o tym imieniu i nazwisku). */
function personAccounts(p: HrPerson, outgoing: Tx[], shared: Set<string>): Set<string> {
  const out = new Set<string>()
  const own = cleanAccount(p.bank_account)
  if (own) out.add(own)
  for (const t of outgoing) {
    const acc = cleanAccount(t.counterparty_account)
    if (acc && !shared.has(acc) && nameMatches(t.counterparty_name, p.first_name, p.last_name)) out.add(acc)
  }
  return out
}

/** Zwrot za zakupy zapłacone z własnych pieniędzy – nie wypłata wynagrodzenia. */
const isReimbursement = (t: Tx) => /\b(zwrot|vratenie|refundacia|повернення|відшкод)/i.test(normText(t.title))

const PAGE = 1000
async function allRows<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  max = 50_000,
): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < PAGE) break
  }
  return out
}

const lastDay = (period: string) => {
  const [y, m] = period.split('-').map(Number)
  return `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}
const shiftDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)

/** Ta sama osoba w Listach obecności i w Pracownikach = jedna osoba w rozliczeniu (po imieniu i nazwisku). */
const nameKey = (p: Pick<HrPerson, 'first_name' | 'last_name'>) =>
  normText(`${p.first_name} ${p.last_name}`).split(' ').sort().join(' ')

/**
 * Osoby z MiSK za okres from..to (RRRR-MM): listy płac i rachunki z miesięcy w okresie,
 * wypłaty od 45 dni przed początkiem do 75 dni po końcu okresu (zaliczki i wypłaty „po terminie”).
 */
export async function loadMiskPeople(companyId: string, from: string, to: string): Promise<ReconPersonInput[]> {
  const sb = createServiceRoleClient()
  const dFrom = `${from}-01`
  const dTo = lastDay(to)
  const payFrom = shiftDays(dFrom, -45)
  const payTo = shiftDays(dTo, 75)

  const people = await loadPeople(sb, companyId)
  const byId = new Map(people.map(p => [`${p.kind}:${p.id}`, p]))
  const groups = new Map<string, { name: string; persons: HrPerson[]; dues: ReconDue[]; payments: ReconPayment[] }>()
  const groupOf = (p: HrPerson) => {
    const k = nameKey(p)
    let g = groups.get(k)
    if (!g) {
      g = { name: `${p.first_name} ${p.last_name}`.trim(), persons: [], dues: [], payments: [] }
      groups.set(k, g)
    }
    if (!g.persons.includes(p)) g.persons.push(p)
    return g
  }

  // Listy płac
  const lists = await allRows<{
    id: string
    name: string | null
    pay_period_start: string | null
    payment_date: string | null
    created_at: string
  }>((f, t) =>
    sb
      .from('payroll_lists')
      .select('id, name, pay_period_start, payment_date, created_at')
      .eq('company_id', companyId)
      .gte('pay_period_start', dFrom)
      .lte('pay_period_start', dTo)
      .order('id')
      .range(f, t),
  )
  const listById = new Map(lists.map(l => [l.id, l]))
  const listPeriods = new Set<string>()
  if (lists.length) {
    const ids = lists.map(l => l.id)
    for (let i = 0; i < ids.length; i += 200) {
      const entries = await allRows<{
        id: string
        payroll_list_id: string
        employee_id: string | null
        net_salary: number | null
        contract_type: string | null
      }>((f, t) =>
        sb
          .from('payroll_entries')
          .select('id, payroll_list_id, employee_id, net_salary, contract_type')
          .in('payroll_list_id', ids.slice(i, i + 200))
          .order('id')
          .range(f, t),
      )
      for (const e of entries) {
        const p = e.employee_id ? byId.get(`employee:${e.employee_id}`) : null
        const l = listById.get(e.payroll_list_id)
        const net = round2(Number(e.net_salary) || 0)
        if (!p || !l || net <= 0) continue
        const g = groupOf(p)
        const period = (l.pay_period_start ?? '').slice(0, 7) || null
        if (period) listPeriods.add(`${nameKey(p)}|${period}`)
        g.dues.push({
          id: `pl:${e.id}`,
          period,
          date: (l.payment_date ?? (period ? lastDay(period) : l.created_at)).slice(0, 10),
          label: l.name?.trim() || PR.list,
          kind: e.contract_type,
          due: net,
          deductions: 0,
        })
      }
    }
  }

  // Rachunki z List obecności (gdy za ten miesiąc ta osoba nie ma listy płac – np. lista od księgowej)
  const months = await allRows<{ period: string; issue_date: string | null; rows: MonthRow[] | null }>((f, t) =>
    sb
      .from('attendance_months')
      .select('period, issue_date, rows')
      .eq('company_id', companyId)
      .gte('period', from)
      .lte('period', to)
      .order('period')
      .range(f, t),
  )
  if (months.length) {
    const workers = await allRows<Worker>((f, t) =>
      sb.from('attendance_workers').select('*').eq('company_id', companyId).order('id').range(f, t),
    )
    const wById = new Map(workers.map(w => [w.id, w]))
    for (const m of months) {
      const issue = m.issue_date ?? defaultIssueDate(m.period)
      for (const r of m.rows ?? []) {
        const w = wById.get(r.worker_id)
        const p = byId.get(`attendance:${r.worker_id}`)
        if (!w || !p) continue
        if (listPeriods.has(`${nameKey(p)}|${m.period}`)) continue
        let toPay = 0
        try {
          toPay = round2(computeRow(m.period, r, w, issue).bill.toPay)
        } catch {
          continue
        }
        if (toPay <= 0) continue
        groupOf(p).dues.push({
          id: `att:${m.period}:${w.id}`,
          period: m.period,
          date: issue,
          label: PR.billLabel(m.period),
          kind: w.contract_type,
          due: toPay,
          deductions: 0,
        })
      }
    }
  }

  // Przelewy z wyciągów (wychodzące do osoby; przychodzące od osoby = zwrot)
  const txs = await allRows<Tx & { amount: number; booking_date: string }>((f, t) =>
    sb
      .from('bank_transactions')
      .select('id, counterparty_name, counterparty_account, title, amount, booking_date')
      .eq('company_id', companyId)
      .gte('booking_date', payFrom)
      .lte('booking_date', payTo)
      .order('id')
      .range(f, t),
  ).catch(() => [])
  const outgoing = txs.filter(t => Number(t.amount) < 0)
  const shared = sharedAccounts(outgoing)
  const used = new Set<string>()
  const allGroups = () => [...groups.values()]
  // Osoby bez list w okresie też mogą mieć wypłaty (nadpłata bez listy) – dokładamy je przy dopasowaniu
  for (const p of people) if (!p.archived) groupOf(p)
  for (const g of allGroups()) {
    const accs = new Set<string>()
    for (const p of g.persons) for (const a of personAccounts(p, outgoing, shared)) accs.add(a)
    for (const t of txs) {
      if (used.has(t.id)) continue
      const acc = cleanAccount(t.counterparty_account)
      const byAcc = acc && accs.has(acc)
      const byName = !acc && g.persons.some(p => nameMatches(t.counterparty_name, p.first_name, p.last_name))
      if (!byAcc && !byName) continue
      const amount = -Number(t.amount)
      if (amount > 0 && isReimbursement(t)) continue
      used.add(t.id)
      g.payments.push({
        id: `bank:${t.id}`,
        date: t.booking_date.slice(0, 10),
        amount: round2(amount),
        title: t.title ?? '',
        source: PR.srcBank,
      })
    }
  }

  // Wypłaty z kasy (KW) z imieniem i nazwiskiem w opisie
  const cash = await allRows<{
    id: string
    kind: string
    entry_date: string
    amount: number
    description: string | null
  }>((f, t) =>
    sb
      .from('company_cash_entries')
      .select('id, kind, entry_date, amount, description')
      .eq('company_id', companyId)
      .eq('kind', 'out')
      .is('deleted_at', null)
      .gte('entry_date', payFrom)
      .lte('entry_date', payTo)
      .order('id')
      .range(f, t),
  ).catch(() => [])
  for (const c of cash) {
    if (/\bzwrot/i.test(normText(c.description))) continue
    const g = allGroups().find(x => x.persons.some(p => nameMatches(c.description, p.first_name, p.last_name)))
    if (!g) continue
    g.payments.push({
      id: `cash:${c.id}`,
      date: c.entry_date.slice(0, 10),
      amount: round2(Math.abs(Number(c.amount) || 0)),
      title: c.description ?? '',
      source: PR.srcCash,
    })
  }

  return allGroups()
    .filter(g => g.dues.length || g.payments.length)
    .map(g => ({
      key: g.persons
        .map(p => `${p.kind}:${p.id}`)
        .sort()
        .join('+'),
      name: g.name,
      dues: g.dues,
      payments: g.payments,
    }))
}

// ───────────────────────── wgrane wydruki konta 231 ─────────────────────────

export interface ReconImportRow {
  id: string
  name: string
  row_count: number
  date_from: string | null
  date_to: string | null
  created_at: string
}

export async function listImports(companyId: string): Promise<ReconImportRow[]> {
  const sb = createServiceRoleClient()
  const { data, error } = await sb
    .from('hr_payroll_recon_imports')
    .select('id, name, row_count, date_from, date_to, created_at')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) throw new Error(error.message)
  return (data ?? []) as ReconImportRow[]
}

export async function getImport(companyId: string, id: string): Promise<ReconPersonInput[] | null> {
  const sb = createServiceRoleClient()
  const { data, error } = await sb
    .from('hr_payroll_recon_imports')
    .select('people')
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data ? ((data.people ?? []) as ReconPersonInput[]) : null
}

export async function saveImport(
  companyId: string,
  userId: string,
  name: string,
  people: ReconPersonInput[],
  rowCount: number,
): Promise<string> {
  const dates = people.flatMap(p => [...p.dues.map(d => d.date), ...p.payments.map(x => x.date)]).sort()
  const sb = createServiceRoleClient()
  const { data, error } = await sb
    .from('hr_payroll_recon_imports')
    .insert({
      company_id: companyId,
      name: name.slice(0, 200) || PR.defaultImportName,
      people,
      row_count: rowCount,
      date_from: dates[0] ?? null,
      date_to: dates[dates.length - 1] ?? null,
      created_by: userId,
    })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  return data.id as string
}

export async function deleteImport(companyId: string, id: string) {
  const sb = createServiceRoleClient()
  await sb.from('hr_payroll_recon_marks').delete().eq('company_id', companyId).eq('source', `import:${id}`)
  const { error } = await sb.from('hr_payroll_recon_imports').delete().eq('company_id', companyId).eq('id', id)
  if (error) throw new Error(error.message)
}

// ───────────────────────── oznaczenia osób ─────────────────────────

export interface ReconMark {
  person_key: string
  status: MarkStatus
  amount: number | null
  note: string | null
  updated_at: string
}

export async function listMarks(companyId: string, source: string): Promise<ReconMark[]> {
  const sb = createServiceRoleClient()
  const { data, error } = await sb
    .from('hr_payroll_recon_marks')
    .select('person_key, status, amount, note, updated_at')
    .eq('company_id', companyId)
    .eq('source', source)
  if (error) throw new Error(error.message)
  return (data ?? []) as ReconMark[]
}

export async function setMark(
  companyId: string,
  userId: string,
  source: string,
  personKey: string,
  mark: { status: MarkStatus; amount?: number | null; note?: string | null } | null,
) {
  const sb = createServiceRoleClient()
  if (!mark) {
    const { error } = await sb
      .from('hr_payroll_recon_marks')
      .delete()
      .eq('company_id', companyId)
      .eq('source', source)
      .eq('person_key', personKey)
    if (error) throw new Error(error.message)
    return
  }
  const { error } = await sb.from('hr_payroll_recon_marks').upsert(
    {
      company_id: companyId,
      source,
      person_key: personKey,
      status: mark.status,
      amount: mark.amount ?? null,
      note: mark.note?.slice(0, 1000) || null,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'company_id,source,person_key' },
  )
  if (error) throw new Error(error.message)
}

import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { emailTrustedForMatching } from '@/lib/auth/trusted-email'
import type { SessionUser } from '@/lib/session'
import { REMINDER_TZ } from '@/lib/si-msk/assistant-actions-texts'
import { localParts } from '@/lib/si-msk/reminders-core'
import { addDays, forecast } from '@/lib/si-msk/cash-forecast-core'
import { buildCashInput } from '@/lib/si-msk/cash-forecast'
import { saleOrIssueFilter } from '@/lib/invoicing/sale-period'
import { projectCosts, projectExpenses, projectInvoices } from '@/lib/invoicing/projects'
import { loadAlertStates, type AlertState } from '@/lib/construction/budget-store'
import {
  FLOW_IN,
  cashCoverageMonths,
  companySignals,
  likeExact,
  grantSummary,
  lastMonths,
  moneySummary,
  monthSeries,
  projectKpi,
  shareOf,
  yearOverYear,
  type DatedAmount,
  type FlowKind,
  type FlowRow,
  type GrantRow,
  type GrantStatus,
} from './core'
import { withEffectiveDue } from '@/lib/tax/due-dates'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Panel inwestora – dane z bazy. Plik identyczny w PL, SK i UA.
 *
 * Kto widzi spółkę w panelu:
 * - Właściciel i Administrator firmy (company_users) – widzą wszystko i zarządzają udziałowcami, wkładami i grantami,
 * - udziałowiec wpisany w investor_stakes (po koncie albo e-mailu) z „Ma dostęp do Panelu inwestora” – tylko podgląd,
 *   bez dostępu do reszty programu (chyba że ma też inną rolę w firmie).
 * Inwestor widzi listę udziałowców spółki, ale wkłady i wypłaty tylko swoje.
 */

export type InvestorMode = 'owner' | 'investor'

export interface ScopeCompany {
  id: string
  name: string
  nip: string | null
  mode: InvestorMode
  stakeId: string | null
  sharePct: number | null
}

// Panel inwestora prowadzi tylko Właściciel firmy; udziałowcy widzą go przez swoje udziały
const MANAGER_ROLES = new Set(['company_owner'])
const MAX_COMPANIES = 24

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export const isMissingInvestorTable = (msg?: string | null) =>
  !!msg &&
  /investor_stakes|investor_flows|company_grants/.test(msg) &&
  /does not exist|schema cache|Could not find/i.test(msg)

export function investorToday(now = new Date()): string {
  return localParts(now, REMINDER_TZ).date
}

interface StakeRow {
  id: string
  company_id: string
  user_id: string | null
  name: string
  email: string | null
  share_pct: number | null
  role_label: string | null
  responsibility: string | null
  panel_access: boolean
}

/** Udziały osoby: po koncie i po e-mailu (wpis po e-mailu dostaje od razu user_id). */
async function myStakes(db: SupabaseClient, user: SessionUser): Promise<{ rows: StakeRow[]; missing: boolean }> {
  const cols = 'id, company_id, user_id, name, email, share_pct, role_label, responsibility, panel_access'
  // Wiązanie po e-mailu tylko dla kont z prawdziwym adresem (nie demo zakładane na dowolny e-mail)
  const mailOk = !!user.email && !user.previewBy && (await emailTrustedForMatching(user.id))
  const [byId, byMail] = await Promise.all([
    db.from('investor_stakes').select(cols).eq('user_id', user.id),
    mailOk
      ? db.from('investor_stakes').select(cols).is('user_id', null).ilike('email', likeExact(user.email))
      : Promise.resolve({ data: [], error: null }),
  ])
  if (byId.error) return { rows: [], missing: isMissingInvestorTable(byId.error.message) }
  const mail = (byMail.data ?? []) as StakeRow[]
  if (mail.length) {
    await db
      .from('investor_stakes')
      .update({ user_id: user.id })
      .in(
        'id',
        mail.map(m => m.id),
      )
  }
  return {
    rows: [...((byId.data ?? []) as StakeRow[]), ...mail.map(m => ({ ...m, user_id: user.id }))],
    missing: false,
  }
}

/** Spółki w portfelu osoby. */
export async function investorScope(
  user: SessionUser,
): Promise<{ companies: ScopeCompany[]; needsMigration: boolean }> {
  const db = createServiceRoleClient()
  const [members, stakes] = await Promise.all([
    db.from('company_users').select('company_id, role').eq('user_id', user.id),
    myStakes(db, user),
  ])
  const managed = new Set(
    ((members.data ?? []) as { company_id: string; role: string }[])
      .filter(m => MANAGER_ROLES.has(m.role))
      .map(m => m.company_id),
  )
  const stakeBy = new Map<string, StakeRow>()
  for (const s of stakes.rows) if (!stakeBy.has(s.company_id) || s.panel_access) stakeBy.set(s.company_id, s)
  const ids = [...new Set([...managed, ...[...stakeBy.values()].filter(s => s.panel_access).map(s => s.company_id)])]
  if (!ids.length) return { companies: [], needsMigration: stakes.missing }
  const { data } = await db.from('companies').select('id, name, nip, deleted_at').in('id', ids)
  const companies = ((data ?? []) as { id: string; name: string; nip: string | null; deleted_at: string | null }[])
    .filter(c => !c.deleted_at)
    .map(c => {
      const s = stakeBy.get(c.id)
      return {
        id: c.id,
        name: c.name,
        nip: c.nip,
        mode: (managed.has(c.id) ? 'owner' : 'investor') as InvestorMode,
        stakeId: s?.id ?? null,
        sharePct: s?.share_pct == null ? null : num(s.share_pct),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
    .slice(0, MAX_COMPANIES)
  return { companies, needsMigration: stakes.missing }
}

export async function canManage(userId: string, companyId: string): Promise<boolean> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('role, companies!inner(deleted_at)')
    .eq('user_id', userId)
    .eq('company_id', companyId)
    .is('companies.deleted_at', null) // usunięta firma: role już nie działają (przegląd 15.12, D-L7)
  return ((data ?? []) as { role: string }[]).some(r => MANAGER_ROLES.has(r.role))
}

/** Równoległe liczenie z limitem (portfel do 24 spółek – bez zalewania bazy zapytaniami naraz). */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
  max = 20000,
): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await page(from, from + 999)
    if (error) break
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < 1000) break
  }
  return out
}

/** Przychody i koszty netto (waluta główna) z 24 miesięcy. */
async function moneyFlows(db: SupabaseClient, companyId: string, from: string, to: string) {
  const [own, ksefSales, purchases] = await Promise.all([
    fetchAll<{
      id: string
      issue_date: string | null
      sale_date: string | null
      net_total: number
      net_pln: number | null
      ksef_number: string | null
    }>((a, b) =>
      db
        .from('sales_invoices')
        .select('id, issue_date, sale_date, net_total, net_pln, ksef_number')
        .eq('company_id', companyId)
        .eq('status', 'issued')
        .neq('kind', 'PRO')
        .or(saleOrIssueFilter(from, to))
        .order('id')
        .range(a, b),
    ),
    fetchAll<{
      id: string
      issue_date: string | null
      net_amount: number
      net_pln: number | null
      ksef_number: string | null
    }>((a, b) =>
      db
        .from('ksef_imported_invoices')
        .select('id, issue_date, net_amount, net_pln, ksef_number')
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .not('review_status', 'in', '(hidden,rejected)')
        .gte('issue_date', from)
        .lte('issue_date', to)
        .order('id')
        .range(a, b),
    ),
    fetchAll<{ id: string; issue_date: string | null; net_amount: number; net_pln: number | null }>((a, b) =>
      db
        .from('ksef_imported_invoices')
        .select('id, issue_date, net_amount, net_pln')
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject2')
        .not('review_status', 'in', '(hidden,rejected)')
        .is('private_status', null)
        .gte('issue_date', from)
        .lte('issue_date', to)
        .order('id')
        .range(a, b),
    ),
  ])
  const ownKsef = new Set(own.map(r => r.ksef_number).filter(Boolean))
  const revenue: DatedAmount[] = [
    ...own.map(r => ({ date: r.sale_date || r.issue_date, amount: num(r.net_pln ?? r.net_total) })),
    ...ksefSales
      .filter(r => !r.ksef_number || !ownKsef.has(r.ksef_number))
      .map(r => ({ date: r.issue_date, amount: num(r.net_pln ?? r.net_amount) })),
  ]
  const costs: DatedAmount[] = purchases.map(r => ({ date: r.issue_date, amount: num(r.net_pln ?? r.net_amount) }))
  return { revenue, costs }
}

async function cashFigures(db: SupabaseClient, companyId: string) {
  try {
    const { input } = await buildCashInput(db, { companyId, sections: ['sales', 'costs'] })
    const hs = forecast(input, [30, 60, 90])
    const overdue = input.receivables.filter(r => !r.date || r.date < input.today).reduce((s, r) => s + r.amount, 0)
    return {
      start: input.start,
      startNote: input.startNote,
      overdue: Math.round(overdue * 100) / 100,
      horizons: hs.map(h => ({
        days: h.days,
        end: h.end,
        cautious: h.endCautious,
        optimistic: h.endOptimistic,
        low: h.low,
      })),
    }
  } catch {
    return null
  }
}

interface FlowDb extends FlowRow {
  id: string
  flow_date: string
  project_id: string | null
  note: string | null
}

async function flowsOf(db: SupabaseClient, companyId: string) {
  const { data, error } = await db
    .from('investor_flows')
    .select('id, stake_id, kind, amount, flow_date, project_id, note')
    .eq('company_id', companyId)
    .order('flow_date', { ascending: false })
    .limit(500)
  if (error) return [] as FlowDb[]
  return ((data ?? []) as FlowDb[]).map(f => ({ ...f, amount: num(f.amount) }))
}

interface GrantDb extends GrantRow {
  id: string
  name: string
  program: string | null
  own_share_pct: number | null
  project_id: string | null
  responsible: string | null
  link: string | null
  notes: string | null
}

async function grantsOf(db: SupabaseClient, companyId: string) {
  const { data, error } = await db
    .from('company_grants')
    .select('*')
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) return [] as GrantDb[]
  const n = (v: unknown) => (v === null || v === undefined ? null : num(v))
  return ((data ?? []) as Record<string, unknown>[]).map(g => ({
    id: g.id as string,
    name: g.name as string,
    program: (g.program as string) ?? null,
    status: g.status as GrantStatus,
    amount_requested: n(g.amount_requested),
    amount_granted: n(g.amount_granted),
    amount_received: n(g.amount_received),
    amount_spent: n(g.amount_spent),
    own_share_pct: n(g.own_share_pct),
    apply_deadline: (g.apply_deadline as string) ?? null,
    settle_deadline: (g.settle_deadline as string) ?? null,
    project_id: (g.project_id as string) ?? null,
    responsible: (g.responsible as string) ?? null,
    link: (g.link as string) ?? null,
    notes: (g.notes as string) ?? null,
  }))
}

/** Podsumowanie spółki do kafelka portfela (i nagłówka szczegółów). */
export async function companySummary(c: ScopeCompany, today = investorToday()) {
  const db = createServiceRoleClient()
  const months = lastMonths(today, 24)
  const from = `${months[0]}-01`
  const [{ revenue, costs }, cash, flows, grants] = await Promise.all([
    moneyFlows(db, c.id, from, today),
    cashFigures(db, c.id),
    flowsOf(db, c.id),
    grantsOf(db, c.id),
  ])
  const yoy = yearOverYear(monthSeries(months, revenue, costs))
  const mine = c.stakeId ? flows.filter(f => f.stake_id === c.stakeId) : []
  const grantSum = grantSummary(grants, today)
  return {
    company: { id: c.id, name: c.name, nip: c.nip, mode: c.mode, sharePct: c.sharePct },
    months: yoy.last,
    now: yoy.now,
    before: yoy.before,
    revenueChange: yoy.revenueChange,
    resultChange: yoy.resultChange,
    cash,
    my: c.stakeId ? { ...moneySummary(mine), shareOfResult: shareOf(yoy.now.result, c.sharePct) } : null,
    grants: grantSum,
    /** na ile miesięcy średnich kosztów wystarcza gotówka */
    coverageMonths: cashCoverageMonths(cash?.start, yoy.now.costs),
    signals: companySignals({
      today,
      now: yoy.now,
      revenueChange: yoy.revenueChange,
      cash,
      nextGrantDeadline: grantSum.nextDeadline,
    }),
    _flows: flows,
    _grants: grants,
  }
}

export type CompanySummary = Omit<Awaited<ReturnType<typeof companySummary>>, '_flows' | '_grants'>

export function publicSummary(s: Awaited<ReturnType<typeof companySummary>>): CompanySummary {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { _flows, _grants, ...rest } = s
  return rest
}

/** Przedsięwzięcia: aktywne projekty z przychodami, kosztami, budżetem i ROI. */
async function projectsOf(db: SupabaseClient, companyId: string) {
  let res = await db
    .from('projects')
    .select('id, name, status, start_date, end_date, budget_revenue')
    .eq('company_id', companyId)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(12)
  if (res.error)
    res = (await db
      .from('projects')
      .select('id, name, status, start_date, end_date')
      .eq('company_id', companyId)
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(12)) as typeof res
  const projects = (res.data ?? []) as {
    id: string
    name: string
    status: string
    start_date: string | null
    end_date: string | null
    budget_revenue?: number | null
  }[]
  if (!projects.length) return []
  const ids = projects.map(p => p.id)
  const [invoices, costs, expenses, lines, alertStates] = await Promise.all([
    projectInvoices(ids).catch(() => []),
    projectCosts(ids).catch(() => []),
    projectExpenses(ids).catch(() => []),
    allRows(db.from('project_budget_lines').select('project_id, planned_amount').in('project_id', ids)),
    // Ostrzeżenia i prognoza z ostatniego przeliczenia budżetu (karta projektu / codzienne sprawdzenie)
    loadAlertStates(ids).catch(() => new Map<string, AlertState>()),
  ])
  const sum = <T>(xs: T[], key: (x: T) => string, val: (x: T) => number) => {
    const m = new Map<string, number>()
    for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + val(x))
    return m
  }
  const rev = sum(
    invoices,
    i => i.project_id ?? '',
    i => num(i.net ?? i.gross),
  )
  const cost = sum(
    costs,
    c => c.project_id,
    c => num(c.net_amount),
  )
  const exp = sum(
    expenses,
    e => e.project_id,
    e => num(e.amount),
  )
  const plan = sum(
    ((lines.error ? [] : lines.data) ?? []) as { project_id: string; planned_amount: number }[],
    l => l.project_id,
    l => num(l.planned_amount),
  )
  return projects.map(p => {
    const figures = {
      revenue: Math.round((rev.get(p.id) ?? 0) * 100) / 100,
      costs: Math.round(((cost.get(p.id) ?? 0) + (exp.get(p.id) ?? 0)) * 100) / 100,
      planned: plan.has(p.id) ? Math.round(plan.get(p.id)! * 100) / 100 : null,
      revenuePlan: p.budget_revenue == null ? null : num(p.budget_revenue),
    }
    const st = alertStates.get(p.id)
    return {
      id: p.id,
      name: p.name,
      start_date: p.start_date,
      end_date: p.end_date,
      ...figures,
      ...projectKpi(figures),
      alerts: (st?.items ?? []).map(a => ({ level: a.level, text: a.text })),
      roiForecast: st?.figures?.roi ?? null,
      forecastCost: st?.figures?.forecastCost ?? null,
    }
  })
}

/** Szczegóły spółki w panelu. */
export async function companyDetail(c: ScopeCompany, today = investorToday()) {
  const db = createServiceRoleClient()
  const ago = addDays(today, -400)
  const [summary, projects, stakesRes, members, taxes] = await Promise.all([
    companySummary(c, today),
    projectsOf(db, c.id),
    db
      .from('investor_stakes')
      .select('id, user_id, name, email, share_pct, role_label, responsibility, panel_access')
      .eq('company_id', c.id)
      .order('share_pct', { ascending: false, nullsFirst: false }),
    db.from('company_users').select('user_id, role, users:user_id (name, email)').eq('company_id', c.id).limit(200),
    db
      .from('tax_obligations')
      .select('id, tax_type, month, amount, paid_amount, due_date, status')
      .eq('company_id', c.id)
      .not('sent_at', 'is', null)
      .neq('tax_type', 'FEE')
      .gte('due_date', ago)
      .order('due_date', { ascending: false })
      .limit(10),
  ])
  const owner = c.mode === 'owner'
  const taxRows = withEffectiveDue(taxes.error ? [] : taxes.data).map(t => ({
    ...(t as { id: string; tax_type: string; month: string | null; due_date: string | null; status: string | null }),
    amount: num((t as { amount: unknown }).amount),
    paid_amount: num((t as { paid_amount: unknown }).paid_amount),
  }))
  const stakes = ((stakesRes.error ? [] : stakesRes.data) ?? []) as StakeRow[]
  const stakeName = new Map(stakes.map(s => [s.id, s.name]))
  const flows = summary._flows.filter(f => owner || f.stake_id === c.stakeId)
  // Zespół: jedna osoba raz, z najważniejszą rolą
  const order = ['company_owner', 'company_admin', 'accountant', 'hr', 'invoicer', 'viewer', 'employee']
  const team = new Map<string, { name: string; roles: string[] }>()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const m of (members.data ?? []) as any[]) {
    const u = Array.isArray(m.users) ? m.users[0] : m.users
    // e-mail zamiast imienia tylko dla Właściciela – udziałowiec nie dostaje adresów zespołu
    const t: { name: string; roles: string[] } = team.get(m.user_id) ?? {
      name: String(u?.name || (owner ? u?.email : '') || '—'),
      roles: [],
    }
    t.roles.push(m.role)
    team.set(m.user_id, t)
  }
  return {
    ...publicSummary(summary),
    today,
    // W szczegółach sygnały uwzględniają też podatki i składki po terminie
    signals: companySignals({
      today,
      now: summary.now,
      revenueChange: summary.revenueChange,
      cash: summary.cash,
      nextGrantDeadline: summary.grants.nextDeadline,
      taxes: taxRows.map(t => ({ left: t.amount - t.paid_amount, due_date: t.due_date })),
    }),
    projects,
    stakes: stakes.map(s => ({
      id: s.id,
      name: s.name,
      // e-maile udziałowców widzi tylko Właściciel/Administrator
      email: owner ? s.email : null,
      share_pct: s.share_pct == null ? null : num(s.share_pct),
      role_label: s.role_label,
      responsibility: s.responsibility,
      panel_access: s.panel_access,
      linked: !!s.user_id,
      mine: s.id === c.stakeId,
    })),
    team: [...team.values()]
      .map(t => ({ name: t.name, roles: t.roles.sort((a, b) => order.indexOf(a) - order.indexOf(b)) }))
      .sort((a, b) => order.indexOf(a.roles[0]) - order.indexOf(b.roles[0]) || a.name.localeCompare(b.name, 'pl'))
      .slice(0, 30),
    flows: flows.slice(0, 100).map(f => ({
      ...f,
      stake_name: stakeName.get(f.stake_id) ?? '—',
      incoming: (FLOW_IN as readonly FlowKind[]).includes(f.kind),
    })),
    grantsList: summary._grants,
    taxes: taxRows,
  }
}

export type CompanyDetail = Awaited<ReturnType<typeof companyDetail>>

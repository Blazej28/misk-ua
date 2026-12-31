import { createServiceRoleClient } from '@/lib/supabase/server'
import { listCategories } from './categories'
import { listScopes } from './scopes'
import {
  costTotals,
  partInHome,
  projectCosts,
  projectExpenses,
  projectInvoices,
  projectTotals,
  type Project,
} from './projects'
import { hasDocKind } from './offer-store'
import { computeBudget, sortLines, type BudgetLine, type CostEntry } from './project-budget-core'
import { BUDGET_T } from './project-budget-texts'
import { journalCostTotals } from '@/lib/site-workers/service'
import {
  cashflowSeries,
  monthsBetween,
  profitability,
  projectAlerts,
  projectCash,
  type AlertItem,
  type ProjectMoney,
} from '@/lib/construction/core'
import { loadAssignments, saveAlertState } from '@/lib/construction/budget-store'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

/** Wszystkie kolumny – działa też przed migracją 253 (terminy i zaawansowanie wtedy puste). */
export const BUDGET_COLUMNS = '*'

/** Brak tabeli albo kolumn (migracja 247 jeszcze nie weszła). */
export const isMissingBudgetTable = (msg?: string | null) =>
  !!msg &&
  /project_budget_lines|budget_revenue|budget_offer_id/.test(msg) &&
  /does not exist|schema cache|Could not find/i.test(msg)

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const toLine = (r: Record<string, unknown>): BudgetLine => ({
  ...(r as unknown as BudgetLine),
  planned_amount: Number(r.planned_amount) || 0,
  actual_manual: n(r.actual_manual),
  sale_amount: n(r.sale_amount),
  quantity: n(r.quantity),
  progress_pct: Number(r.progress_pct) || 0,
  start_date: (r.start_date as string) ?? null,
  end_date: (r.end_date as string) ?? null,
  responsible: (r.responsible as string) ?? null,
})

/** Koszty projektu jako wpisy do budżetu: faktury (całe i pozycje „KILKA”), wydatki bez faktur, rachunki z dziennika. */
async function costEntries(projectId: string, withJournal: boolean) {
  const supabase = createServiceRoleClient()
  const [whole, parts, expenses, journal] = await Promise.all([
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select('id, invoice_number, seller_name, issue_date, net_amount, net_pln, category_id, scope_id')
        .eq('project_id', projectId)
        .eq('subject_type', 'Subject2')
        .not('review_status', 'in', '(hidden,rejected)'),
    ),
    allRows(
      supabase
        .from('invoice_line_allocations')
        .select(
          'id, invoice_id, line_no, name, net_amount, category_id, scope_id, ksef_imported_invoices!inner(invoice_number, seller_name, issue_date, net_amount, net_pln, cost_split)',
        )
        .eq('project_id', projectId)
        .eq('ksef_imported_invoices.cost_split', true)
        .not('ksef_imported_invoices.review_status', 'in', '(hidden,rejected)'),
    ),
    projectExpenses([projectId]),
    withJournal
      ? journalCostTotals([projectId])
      : Promise.resolve(new Map<string, { laborEstimate: number; receipts: number; hours: number }>()),
  ])
  const entries: CostEntry[] = []
  for (const r of (whole.data ?? []) as Record<string, unknown>[]) {
    entries.push({
      key: `inv:${r.id}`,
      kind: 'invoice',
      net: Number(r.net_pln ?? r.net_amount) || 0,
      category_id: (r.category_id as string) ?? null,
      scope_id: (r.scope_id as string) ?? null,
      label: [r.invoice_number ?? BUDGET_T.noNumber, r.seller_name].filter(Boolean).join(' · '),
      date: (r.issue_date as string) ?? null,
      href: `/ksef/${r.id}?from=invoices`,
    })
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const r of (parts.data ?? []) as any[]) {
    const inv = r.ksef_imported_invoices ?? {}
    entries.push({
      key: `line:${r.id}`,
      kind: 'invoice',
      net: partInHome(Number(r.net_amount) || 0, inv.net_amount, inv.net_pln),
      category_id: r.category_id ?? null,
      scope_id: r.scope_id ?? null,
      label:
        `${inv.invoice_number ?? BUDGET_T.noNumber} · ${BUDGET_T.lineOfInvoice} ${r.line_no}: ${r.name ?? ''}`.trim(),
      date: inv.issue_date ?? null,
      href: `/ksef/${r.invoice_id}?from=invoices`,
    })
  }
  for (const e of expenses) {
    entries.push({
      key: `exp:${e.id}`,
      kind: 'expense',
      net: e.amount,
      category_id: null,
      scope_id: null,
      label: e.title,
      date: e.expense_date,
    })
  }
  const j = journal.get(projectId)
  if (j && j.receipts > 0) {
    entries.push({
      key: 'journal',
      kind: 'journal',
      net: j.receipts,
      category_id: null,
      scope_id: null,
      label: BUDGET_T.journalEntry,
    })
  }
  entries.sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')))
  return { entries, laborEstimate: j?.laborEstimate ?? 0, hasJournal: !!j }
}

/** Oferty firmy do „Utwórz z oferty” (najpierw przypięte do projektu). */
async function offersFor(project: Project) {
  const supabase = createServiceRoleClient()
  const withKind = await hasDocKind()
  let q = supabase
    .from('sales_offers')
    .select('id, number, title, buyer_name, net_total, currency, status, project_id, issue_date')
    .eq('company_id', project.company_id)
  if (withKind) q = q.eq('doc_kind', 'offer')
  const { data } = await q.order('issue_date', { ascending: false }).limit(200)
  return ((data ?? []) as Record<string, unknown>[])
    .map(o => ({ ...o, net_total: Number(o.net_total) || 0, linked: o.project_id === project.id }))
    .sort((a, b) => Number(b.linked) - Number(a.linked))
}

/** Pozycje budżetu projektu (posortowane). */
export async function budgetLines(projectId: string): Promise<BudgetLine[]> {
  const { data, error } = await allRows(
    createServiceRoleClient().from('project_budget_lines').select('*').eq('project_id', projectId),
  )
  if (error) throw new Error(error.message)
  return sortLines(((data ?? []) as Record<string, unknown>[]).map(toLine))
}

/** Inne projekty firmy z budżetem (do „Kopiuj z innego projektu”). */
async function budgetSources(project: Project) {
  const supabase = createServiceRoleClient()
  const { data } = await allRows(
    supabase
      .from('project_budget_lines')
      .select('project_id, planned_amount')
      .eq('company_id', project.company_id)
      .neq('project_id', project.id),
  )
  const agg = new Map<string, { lines: number; planned: number }>()
  for (const r of (data ?? []) as { project_id: string; planned_amount: number }[]) {
    const a = agg.get(r.project_id) ?? { lines: 0, planned: 0 }
    a.lines += 1
    a.planned += Number(r.planned_amount) || 0
    agg.set(r.project_id, a)
  }
  if (!agg.size) return []
  const { data: ps } = await supabase
    .from('projects')
    .select('id, name, status, start_date')
    .in('id', [...agg.keys()])
  return ((ps ?? []) as { id: string; name: string; status: string; start_date: string | null }[])
    .map(p => ({ ...p, lines: agg.get(p.id)!.lines, planned: Math.round(agg.get(p.id)!.planned * 100) / 100 }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

/** Pełny budżet projektu do karty projektu (z ostrzeżeniami, gotówką, opłacalnością i cashflow). */
export async function loadBudget(
  project: Project & { budget_revenue?: number | null; budget_offer_id?: string | null },
  opts: { withJournal: boolean; light?: boolean },
) {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase.from('project_budget_lines').select('*').eq('project_id', project.id)
  if (error) {
    if (isMissingBudgetTable(error.message) || /relation .* does not exist/i.test(error.message))
      return { needsMigration: true as const }
    throw new Error(error.message)
  }
  const lines = ((data ?? []) as Record<string, unknown>[]).map(toLine)
  const today = todayInCountry()
  const [{ entries, laborEstimate, hasJournal }, invoices, costs, assign, categories, scopes, offers, copySources] =
    await Promise.all([
      costEntries(project.id, opts.withJournal),
      projectInvoices([project.id]),
      projectCosts([project.id]).catch(() => []),
      loadAssignments(project.id),
      opts.light ? Promise.resolve([]) : listCategories(project.company_id).catch(() => []),
      opts.light ? Promise.resolve([]) : listScopes(project.company_id).catch(() => []),
      opts.light ? Promise.resolve([]) : offersFor(project).catch(() => []),
      opts.light ? Promise.resolve([]) : budgetSources(project).catch(() => []),
    ])
  const budget = computeBudget(lines, entries, laborEstimate, today, assign.map)
  const revenueActual = Math.round(invoices.reduce((s, i) => s + (i.net ?? i.gross ?? 0), 0) * 100) / 100
  const revenuePlan = project.budget_revenue == null ? null : Number(project.budget_revenue)
  const pt = projectTotals(invoices)
  const ct = costTotals(costs)
  const otherPaid = entries.filter(e => e.kind !== 'invoice').reduce((s, e) => s + e.net, 0)
  const money: ProjectMoney = {
    plannedCost: budget.plannedCost,
    actualCost: budget.actualCost,
    forecastCost: budget.forecastCost,
    revenuePlan,
    revenueActual,
    received: pt.paid,
    receivable: pt.remaining,
    costsPaid: Math.round((ct.gross - ct.unpaid + otherPaid) * 100) / 100,
    costsUnpaid: ct.unpaid,
  }
  const alerts: AlertItem[] =
    lines.length || revenuePlan != null ? projectAlerts(money, budget.rows, project, today) : []
  const months = monthsBetween(project.start_date, project.end_date)
  const profit = {
    plan: profitability(revenuePlan, budget.plannedCost, 0, months),
    forecast: profitability(
      revenuePlan == null ? null : Math.max(revenuePlan, revenueActual),
      budget.forecastCost,
      0,
      months,
    ),
    months,
  }
  const allCosts = [...budget.rows.flatMap(r => r.entries), ...budget.unassigned.entries]
  const cashflow = cashflowSeries(
    budget.rows,
    allCosts,
    invoices.map(i => ({ net: Number(i.net ?? i.gross ?? 0), date: i.issue_date ?? null })),
    revenuePlan,
    project,
    today,
  )
  await saveAlertState(project, alerts, { ...money, roi: profit.forecast.roi, margin: profit.forecast.margin }).catch(
    () => undefined,
  )
  return {
    needsMigration: false as const,
    ...budget,
    revenuePlan,
    revenueActual,
    laborEstimate,
    hasJournal,
    categories: categories.map(c => ({ id: c.id, name: c.name, archived: c.archived })),
    scopes: scopes.map(s => ({ id: s.id, name: s.name, archived: s.archived })),
    offers,
    copySources,
    project: {
      name: project.name,
      start_date: project.start_date,
      end_date: project.end_date,
      site_address: project.site_address ?? null,
    },
    /** Przed migracją 253 nie ma terminów etapów */
    hasSchedule: lines.length === 0 ? true : 'progress_pct' in ((data ?? [])[0] as object),
    /** Przed migracją pakietu budowlanego nie da się przypinać kosztów do pozycji */
    hasAssignments: assign.available,
    money,
    cash: projectCash(money),
    alerts,
    profit,
    cashflow,
  }
}

export type LoadedBudget = Exclude<Awaited<ReturnType<typeof loadBudget>>, { needsMigration: true }>

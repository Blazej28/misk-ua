import { HOME_CURRENCY } from '@/lib/country'
import { costTotals, expenseTotals, projectCosts, projectExpenses, projectInvoices } from '@/lib/invoicing/projects'
import { SPLIT_LINE_BASE, splitInvoice } from '@/lib/it-projects/invoice-split-core'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { round2 } from '@/lib/utils'
import type { OpenCost, Period, ProjectPart, ProjectPartsData } from './parts-core'

/** Części projektu: odczyt sum i rozdzielanie kosztów z faktury na części (tylko serwer, po sprawdzeniu dostępu). */

const db = () => createServiceRoleClient()

async function must<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return data
}

/** Czy projekt może być nadrzędny; zwraca komunikat błędu albo null. */
export async function parentError(companyId: string, parentId: unknown, selfId?: string): Promise<string | null> {
  if (!parentId) return null
  const bad = 'Wybierz projekt nadrzędny z listy (projekt tej firmy, który sam nie jest częścią innego).'
  if (parentId === selfId) return 'Projekt nie może być częścią samego siebie.'
  const { data } = await db()
    .from('projects')
    .select('id, parent_id')
    .eq('company_id', companyId)
    .eq('id', String(parentId))
    .maybeSingle()
  if (!data || data.parent_id) return bad
  if (!selfId) return null
  const { data: parts } = await db().from('projects').select('id').eq('parent_id', selfId).limit(1)
  return parts?.length ? 'Ten projekt ma już swoje części, więc nie może być częścią innego.' : null
}

interface Allocation {
  invoice_id: string
  line_no: number
  name: string | null
  net_amount: number
  gross_amount: number
  category_id: string | null
  scope_id: string | null
}
const ALLOC_COLS = 'invoice_id, line_no, name, net_amount, gross_amount, category_id, scope_id'
const INVOICE_COLS =
  'id, company_id, invoice_number, seller_name, issue_date, net_amount, gross_amount, currency, project_id, cost_split, category_id, scope_id'
interface InvoiceRow {
  id: string
  company_id: string
  invoice_number: string | null
  seller_name: string | null
  issue_date: string | null
  net_amount: number
  gross_amount: number
  currency: string | null
  project_id: string | null
  cost_split: boolean
  category_id: string | null
  scope_id: string | null
}

const sum = (rows: Allocation[], k: 'net_amount' | 'gross_amount') =>
  round2(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0))
const byLines = (rows: Allocation[]) => rows.some(r => r.line_no < SPLIT_LINE_BASE)

/** Koszty przypisane wprost do projektu (czekają na rozdzielenie), kwoty w walucie faktury. */
async function openCosts(projectId: string): Promise<OpenCost[]> {
  const [whole, alloc] = await Promise.all([
    allRows(
      db()
        .from('ksef_imported_invoices')
        .select(INVOICE_COLS)
        .eq('project_id', projectId)
        .eq('subject_type', 'Subject2')
        .eq('cost_split', false)
        .not('review_status', 'in', '(hidden,rejected)')
        .order('id'),
    ),
    allRows(
      db()
        .from('invoice_line_allocations')
        .select(`id, ${ALLOC_COLS}, ksef_imported_invoices!inner(${INVOICE_COLS}, review_status)`)
        .eq('project_id', projectId)
        .eq('ksef_imported_invoices.cost_split', true)
        .not('ksef_imported_invoices.review_status', 'in', '(hidden,rejected)')
        .order('id'),
    ),
  ])
  const e = whole.error ?? alloc.error
  if (e) throw new Error(e.message)
  const row = (i: InvoiceRow, net: number, lines: boolean): OpenCost => ({
    invoice_id: i.id,
    number: i.invoice_number,
    seller: i.seller_name,
    issue_date: i.issue_date,
    net,
    currency: i.currency || HOME_CURRENCY,
    by_lines: lines,
  })
  const groups = new Map<string, { i: InvoiceRow; rows: Allocation[] }>()
  for (const r of (alloc.data ?? []) as unknown as (Allocation & { ksef_imported_invoices: InvoiceRow })[]) {
    const g = groups.get(r.invoice_id) ?? { i: r.ksef_imported_invoices, rows: [] }
    g.rows.push(r)
    groups.set(r.invoice_id, g)
  }
  return [
    ...((whole.data ?? []) as unknown as InvoiceRow[]).map(i => row(i, Number(i.net_amount) || 0, false)),
    ...[...groups.values()].map(g => row(g.i, sum(g.rows, 'net_amount'), byLines(g.rows))),
  ].sort((a, b) => String(b.issue_date ?? '').localeCompare(String(a.issue_date ?? '')))
}

export async function loadParts(project: { id: string; name: string; company_id: string }): Promise<ProjectPartsData> {
  const parts = ((await must(
    db()
      .from('projects')
      .select('id, name, kind, status, buyer_name, site_address')
      .eq('company_id', project.company_id)
      .eq('parent_id', project.id)
      .order('name'),
  )) ?? []) as Pick<ProjectPart, 'id' | 'name' | 'kind' | 'status' | 'buyer_name' | 'site_address'>[]
  const partIds = parts.map(p => p.id)
  const ids = [project.id, ...partIds]
  const [invoices, costs, expenses, open, orders] = await Promise.all([
    projectInvoices(ids),
    projectCosts(ids),
    projectExpenses(ids),
    parts.length ? openCosts(project.id) : [],
    rowsIn(partIds, part =>
      db().from('agency_orders').select('id, project_id').eq('company_id', project.company_id).in('project_id', part),
    ),
  ])
  if (orders.error) throw new Error(orders.error.message)
  const orderPlace = new Map(
    ((orders.data ?? []) as { id: string; project_id: string }[]).map(o => [o.id, o.project_id] as const),
  )
  const placements = await rowsIn([...orderPlace.keys()], part =>
    db().from('agency_placements').select('order_id, start_date, end_date').in('order_id', part),
  )
  if (placements.error) throw new Error(placements.error.message)
  const periods = new Map<string, Period[]>()
  for (const p of (placements.data ?? []) as { order_id: string; start_date: string; end_date: string | null }[]) {
    const place = orderPlace.get(p.order_id)!
    periods.set(place, [...(periods.get(place) ?? []), { start: p.start_date, end: p.end_date }])
  }
  const money = (id: string) => ({
    sales: round2(invoices.filter(i => i.project_id === id).reduce((s, i) => s + (i.net ?? i.gross), 0)),
    costs: round2(
      costTotals(costs.filter(c => c.project_id === id)).net +
        expenseTotals(expenses.filter(e => e.project_id === id)).total,
    ),
  })
  return {
    project: { id: project.id, name: project.name, company_id: project.company_id },
    parts: parts.map(p => ({ ...p, ...money(p.id), periods: periods.get(p.id) ?? [] })),
    open,
    own: money(project.id),
  }
}

/**
 * Rozdziela koszt przypisany do projektu na jego części; reszta zostaje na całym projekcie. Inne części faktury
 * (np. przypisane do innych projektów firmy) się nie zmieniają. Zwraca komunikat błędu do pokazania albo null.
 */
export async function divideCost(
  project: { id: string; company_id: string },
  invoiceId: string,
  shares: { project_id: string; net: number }[],
): Promise<string | null> {
  const invoice = (await must(
    db()
      .from('ksef_imported_invoices')
      .select(INVOICE_COLS)
      .eq('id', invoiceId)
      .eq('company_id', project.company_id)
      .eq('subject_type', 'Subject2')
      .maybeSingle(),
  )) as InvoiceRow | null
  if (!invoice) return 'Nie znaleziono faktury.'
  const all = ((await must(
    db().from('invoice_line_allocations').select(`${ALLOC_COLS}, project_id`).eq('invoice_id', invoice.id),
  )) ?? []) as unknown as (Allocation & { project_id: string | null })[]
  const mine = invoice.cost_split ? all.filter(r => r.project_id === project.id) : []
  if (invoice.cost_split ? !mine.length : invoice.project_id !== project.id)
    return 'Ten koszt nie jest już przypisany do tego projektu. Odśwież stronę.'

  const used = shares.filter(s => s.net !== 0)
  const ids = [...new Set(used.map(s => s.project_id))]
  if (!ids.length) return 'Wpisz kwotę przynajmniej przy jednej części.'
  const found = (await must(
    db()
      .from('projects')
      .select('id, name')
      .eq('company_id', project.company_id)
      .eq('parent_id', project.id)
      .in('id', ids),
  )) as { id: string; name: string }[]
  if (found.length !== ids.length) return 'Wybierz części tego projektu.'

  const net = invoice.cost_split ? sum(mine, 'net_amount') : Number(invoice.net_amount) || 0
  const gross = invoice.cost_split ? sum(mine, 'gross_amount') : Number(invoice.gross_amount) || 0
  const now = new Date().toISOString()

  // Cały koszt na jedną część (tak samo dla korekt na minus): zwykłe przypisanie, bez dzielenia
  if (used.length === 1 && round2(used[0].net) === net) {
    if (invoice.cost_split)
      await must(
        db()
          .from('invoice_line_allocations')
          .update({ project_id: ids[0], updated_at: now })
          .eq('invoice_id', invoice.id)
          .eq('project_id', project.id),
      )
    else
      await must(
        db()
          .from('ksef_imported_invoices')
          .update({ project_id: ids[0], project_ai: false, updated_at: now })
          .eq('id', invoice.id)
          .eq('project_id', project.id),
      )
    return null
  }
  if (byLines(mine))
    return 'Ta faktura jest rozpisana na pozycje. Otwórz ją i przy każdej pozycji wybierz część projektu.'

  const r = splitInvoice({ net, gross }, used)
  if ('error' in r) return r.error
  const same = <K extends 'category_id' | 'scope_id'>(k: K) =>
    invoice.cost_split ? (mine.every(m => m[k] === mine[0][k]) ? mine[0][k] : null) : invoice[k]
  const from = Math.max(SPLIT_LINE_BASE, ...all.map(a => a.line_no)) + 1
  const rows = r.parts.map((p, i) => ({
    company_id: invoice.company_id,
    invoice_id: invoice.id,
    line_no: from + i,
    name: p.project_id
      ? `${found.find(f => f.id === p.project_id)!.name}: ${p.percent}% kosztu`
      : `Reszta kosztu (${p.percent}%)`,
    net_amount: p.net,
    gross_amount: p.gross,
    project_id: p.project_id ?? project.id,
    category_id: same('category_id'),
    scope_id: same('scope_id'),
    updated_at: now,
  }))
  // Najpierw nowe części, potem usunięcie starych: przerwany zapis nie gubi kosztu faktury
  await must(db().from('invoice_line_allocations').insert(rows))
  if (invoice.cost_split)
    await must(
      db()
        .from('invoice_line_allocations')
        .delete()
        .eq('invoice_id', invoice.id)
        .in(
          'line_no',
          mine.map(m => m.line_no),
        ),
    )
  else {
    // Pozycje z dawnego, wyłączonego podziału nie mogą wrócić razem z nowym
    await must(db().from('invoice_line_allocations').delete().eq('invoice_id', invoice.id).lt('line_no', from))
    await must(
      db()
        .from('ksef_imported_invoices')
        .update({ cost_split: true, project_id: null, project_ai: false, updated_at: now })
        .eq('id', invoice.id),
    )
  }
  return null
}

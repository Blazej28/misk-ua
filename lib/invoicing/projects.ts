import { createServiceRoleClient } from '@/lib/supabase/server'
import { retentionEnabled } from '@/lib/modules/server'
import { groupLinesByInvoiceProject } from './line-allocations-core'
import { projectCountryOf, projectKindOf } from './project-kinds'
import {
  addYearsMonths,
  paymentSummary,
  recalcPayments,
  tableFor,
  toTarget,
  TARGET_COLUMNS,
  type InvoiceRef,
  type PaymentTarget,
} from './payments'
import { round2 } from '@/lib/utils'
import { rowsIn } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

export interface Project {
  id: string
  company_id: string
  name: string
  buyer_name: string | null
  buyer_nip: string | null
  contract_number: string | null
  start_date: string | null
  end_date: string | null
  retention_percent: number | null
  reminder_years: number
  reminder_months: number
  retention_due_date: string | null
  reminder_sent_at: string | null
  status: 'active' | 'finished' | 'settled'
  notes: string | null
  /** Projekt prywatny, poza księgami firmy (np. remont własnego domu): wydatki bez faktur */
  off_books?: boolean
  /** Projekt, budowa, zlecenie albo centrum kosztów */
  kind?: string
  /** Adres realizacji (budowy) – mapa na karcie projektu */
  site_address?: string | null
  /** Kraj realizacji (kod ISO, np. DE); brak = Polska */
  country?: string | null
  /** Projekt nadrzędny: ten projekt jest jego częścią (np. budowa w projekcie agencji) */
  parent_id?: string | null
  created_at: string
}

export interface ProjectExpense {
  id: string
  project_id: string
  expense_date: string
  title: string
  contractor: string | null
  payment_method: 'cash' | 'transfer' | 'card' | 'other' | null
  amount: number
  notes: string | null
  created_at: string
}

/** Wydatki bez faktur (projekty poza księgami). */
export async function projectExpenses(projectIds: string[]): Promise<ProjectExpense[]> {
  if (!projectIds.length) return []
  const supabase = createServiceRoleClient()
  const { data } = await rowsIn(projectIds, part =>
    supabase
      .from('project_expenses')
      .select('id, project_id, expense_date, title, contractor, payment_method, amount, notes, created_at')
      .in('project_id', part)
      .order('expense_date', { ascending: true })
      .order('created_at', { ascending: true }),
  )
  return ((data ?? []) as ProjectExpense[])
    .map(e => ({ ...e, amount: Number(e.amount) || 0 }))
    .sort((a, b) => String(a.expense_date ?? '').localeCompare(String(b.expense_date ?? '')))
}

export function expenseTotals(expenses: Pick<ProjectExpense, 'amount'>[]) {
  return { count: expenses.length, total: round2(expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0)) }
}

const PAYMENT_METHODS = ['cash', 'transfer', 'card', 'other'] as const

/** Pola wydatku z body żądania; null, gdy brak opisu albo kwoty. */
export function expenseFields(body: Record<string, unknown>) {
  const title = textOrNull(body.title, 300)
  const amount = round2(
    Number(
      String(body.amount ?? '')
        .replace(/\s/g, '')
        .replace(',', '.'),
    ),
  )
  if (!title || !Number.isFinite(amount) || amount <= 0) return null
  const pm = String(body.payment_method ?? '')
  return {
    title,
    amount,
    expense_date: dateOrNull(body.expense_date) ?? todayInCountry(),
    contractor: textOrNull(body.contractor, 200),
    payment_method: (PAYMENT_METHODS as readonly string[]).includes(pm) ? pm : null,
    notes: textOrNull(body.notes, 1000),
  }
}

const dateOrNull = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
const textOrNull = (v: unknown, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const intOr0 = (v: unknown) => {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) && n > 0 ? Math.min(n, 600) : 0
}

/** Pola projektu z body żądania; liczy datę przypomnienia o kaucji. */
export function projectFields(body: Record<string, unknown>) {
  const end_date = dateOrNull(body.end_date)
  const reminder_years = intOr0(body.reminder_years)
  const reminder_months = intOr0(body.reminder_months)
  const pct = Number(String(body.retention_percent ?? '').replace(',', '.'))
  return {
    name: textOrNull(body.name, 200) ?? 'Projekt',
    buyer_name: textOrNull(body.buyer_name),
    buyer_nip: textOrNull(body.buyer_nip, 20)?.replace(/[^0-9A-Za-z]/g, '') || null,
    contract_number: textOrNull(body.contract_number, 100),
    start_date: dateOrNull(body.start_date),
    end_date,
    retention_percent: Number.isFinite(pct) && pct > 0 && pct <= 100 ? round2(pct) : null,
    reminder_years,
    reminder_months,
    retention_due_date:
      end_date && (reminder_years || reminder_months)
        ? addYearsMonths(end_date, reminder_years, reminder_months)
        : null,
    status: ['active', 'finished', 'settled'].includes(String(body.status)) ? String(body.status) : 'active',
    notes: textOrNull(body.notes, 2000),
    off_books: body.off_books === true,
    kind: projectKindOf(body.kind),
    // Adres realizacji (migracja 253); tylko gdy formularz go wysyła
    ...('site_address' in body ? { site_address: textOrNull(body.site_address, 300) } : {}),
    // Kraj realizacji (migracja 469); tylko gdy formularz go wysyła; Polska = null
    // Projekt nadrzędny (migracja 541); firmę i poziom sprawdza parentError
    ...('parent_id' in body ? { parent_id: textOrNull(body.parent_id, 40) } : {}),
    ...('country' in body ? { country: projectCountryOf(body.country) } : {}),
  }
}

/** Faktury z KSeF nie mają terminu płatności w bazie: przyjmujemy 14 dni od wystawienia. */
export const KSEF_DEFAULT_PAYMENT_DAYS = 14

function effectiveDueDate(t: Pick<PaymentTarget, 'due_date' | 'issue_date' | 'source'>) {
  if (t.due_date) return t.due_date
  if (t.source === 'ksef' && t.issue_date) {
    const d = new Date(t.issue_date + 'T12:00:00Z')
    d.setUTCDate(d.getUTCDate() + KSEF_DEFAULT_PAYMENT_DAYS)
    return d.toISOString().slice(0, 10)
  }
  return null
}

/** Kwota po terminie: niezapłacona część (bez kaucji), gdy termin płatności minął. */
export function overdueOf(t: PaymentTarget, summary: ReturnType<typeof paymentSummary>, todayIso = todayInCountry()) {
  const due = effectiveDueDate(t)
  const overdue = !!due && due < todayIso && summary.remainingNow > 0 ? summary.remainingNow : 0
  return { effective_due_date: due, overdue_amount: overdue }
}

export type ProjectInvoice = PaymentTarget & {
  summary: ReturnType<typeof paymentSummary>
  effective_due_date: string | null
  overdue_amount: number
}

/** Wszystkie faktury projektu (z aplikacji i z KSeF) z rozbiciem kwot. */
export async function projectInvoices(projectIds: string[]): Promise<ProjectInvoice[]> {
  if (!projectIds.length) return []
  const supabase = createServiceRoleClient()
  const [app, ksef] = await Promise.all([
    rowsIn(projectIds, part =>
      supabase
        .from('sales_invoices')
        .select(TARGET_COLUMNS.app)
        .in('project_id', part)
        .neq('status', 'cancelled')
        .neq('kind', 'PRO'),
    ),
    rowsIn(projectIds, part =>
      supabase
        .from('ksef_imported_invoices')
        .select(TARGET_COLUMNS.ksef)
        .in('project_id', part)
        .eq('subject_type', 'Subject1'),
    ),
  ])
  return [...(app.data ?? []).map(r => toTarget('app', r)), ...(ksef.data ?? []).map(r => toTarget('ksef', r))]
    .map(t => {
      const summary = paymentSummary(t)
      return { ...t, summary, ...overdueOf(t, summary) }
    })
    .sort((a, b) => String(a.issue_date).localeCompare(String(b.issue_date)))
}

export interface ProjectCost {
  id: string
  project_id: string
  invoice_number: string | null
  seller_name: string | null
  seller_nip: string | null
  issue_date: string | null
  net_amount: number
  vat_amount: number
  gross_amount: number
  payment_status: string | null
  /** Faktura podzielona na pozycje („KILKA”): kwoty to suma pozycji tego projektu */
  split?: boolean
  /** Nazwy pozycji przypisanych do projektu (tylko przy podziale) */
  lines?: string[]
}

const COST_COLUMNS =
  'id, project_id, invoice_number, seller_name, seller_nip, issue_date, net_amount, vat_amount, gross_amount, payment_status, net_pln, vat_pln, gross_pln'

type CostRow = ProjectCost & Partial<Record<'net_pln' | 'vat_pln' | 'gross_pln', number | null>>

/** Kwoty kosztu w walucie firmy: faktura w obcej walucie po kursie NBP (kolumny *_pln liczy baza). */
export function costInHome({ net_pln, vat_pln, gross_pln, ...c }: CostRow): ProjectCost {
  return {
    ...c,
    net_amount: Number(net_pln ?? c.net_amount) || 0,
    vat_amount: Number(vat_pln ?? c.vat_amount) || 0,
    gross_amount: Number(gross_pln ?? c.gross_amount) || 0,
  }
}

/** Część faktury przeliczona tym samym kursem co cała faktura. */
export const partInHome = (part: number, whole: unknown, wholeHome: unknown) =>
  Number(whole) && wholeHome != null ? round2((part * Number(wholeHome)) / Number(whole)) : part

/**
 * Faktury zakupowe (koszty) przypisane do projektów. Bez projektu = koszt ogólny firmy.
 * Faktura podzielona na pozycje trafia do każdego projektu z sumą swoich pozycji.
 */
export async function projectCosts(projectIds: string[]): Promise<ProjectCost[]> {
  if (!projectIds.length) return []
  const supabase = createServiceRoleClient()
  const [whole, parts] = await Promise.all([
    rowsIn(projectIds, part =>
      supabase
        .from('ksef_imported_invoices')
        .select(COST_COLUMNS)
        .in('project_id', part)
        .eq('subject_type', 'Subject2')
        .not('review_status', 'in', '(hidden,rejected)'),
    ),
    rowsIn(projectIds, part =>
      supabase
        .from('invoice_line_allocations')
        .select(
          'invoice_id, project_id, name, net_amount, gross_amount, ksef_imported_invoices!inner(' +
            COST_COLUMNS +
            ', cost_split)',
        )
        .in('project_id', part)
        .eq('ksef_imported_invoices.cost_split', true)
        .not('ksef_imported_invoices.review_status', 'in', '(hidden,rejected)'),
    ),
  ])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const partRows = (parts.data ?? []) as any[]
  const invById = new Map<string, Record<string, unknown>>()
  for (const r of partRows) invById.set(r.invoice_id, r.ksef_imported_invoices)
  const split: ProjectCost[] = groupLinesByInvoiceProject(partRows).map(g => {
    const inv = invById.get(g.invoice_id) as unknown as CostRow
    const net = partInHome(g.net, inv.net_amount, inv.net_pln)
    const gross = partInHome(g.gross, inv.gross_amount, inv.gross_pln)
    return {
      ...costInHome(inv),
      project_id: g.project_id,
      net_amount: net,
      gross_amount: gross,
      vat_amount: round2(gross - net),
      split: true,
      lines: g.names,
    }
  })
  return [...((whole.data ?? []) as unknown as CostRow[]).map(costInHome), ...split].sort((a, b) =>
    String(a.issue_date ?? '').localeCompare(String(b.issue_date ?? '')),
  )
}

export function costTotals(costs: ProjectCost[]) {
  const sum = (f: (c: ProjectCost) => number) => round2(costs.reduce((s, c) => s + (Number(f(c)) || 0), 0))
  return {
    count: costs.length,
    net: sum(c => c.net_amount),
    gross: sum(c => c.gross_amount),
    unpaid: sum(c => (c.payment_status === 'paid' ? 0 : c.gross_amount)),
  }
}

export function projectTotals(invoices: { summary: ReturnType<typeof paymentSummary>; overdue_amount?: number }[]) {
  const overdueList = invoices.filter(i => (i.overdue_amount ?? 0) > 0)
  const sum = (k: keyof ReturnType<typeof paymentSummary>) =>
    round2(invoices.reduce((s, i) => s + Number(i.summary[k]), 0))
  return {
    count: invoices.length,
    gross: sum('gross'),
    paid: sum('paid'),
    remainingNow: sum('remainingNow'),
    retention: sum('retention'),
    retentionHeld: sum('retentionHeld'),
    remaining: sum('remaining'),
    /** Zaległe płatności: po terminie i niezapłacone (bez kaucji) */
    overdue: round2(overdueList.reduce((s, i) => s + Number(i.overdue_amount), 0)),
    overdueCount: overdueList.length,
  }
}

/**
 * Przypisuje fakturę do projektu (albo odpina przy projectId = null).
 * Gdy projekt ma procent kaucji, a faktura jeszcze nie ma kaucji, liczy ją z brutto.
 * Data zwrotu kaucji faktury idzie za datą z projektu.
 */
export async function assignInvoiceToProject(ref: InvoiceRef, project: Project | null) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from(tableFor(ref.source))
    .select(TARGET_COLUMNS[ref.source])
    .eq('id', ref.id)
    .maybeSingle()
  if (!data) throw new Error('Nie znaleziono faktury')
  const t = toTarget(ref.source, data)
  const update: Record<string, unknown> = { project_id: project?.id ?? null }
  if (project) {
    // Kaucja z procentu projektu tylko przy włączonym module kaucji.
    if (t.retention_amount <= 0 && project.retention_percent && (await retentionEnabled(project.company_id))) {
      update.retention_amount = round2((t.gross * Number(project.retention_percent)) / 100)
    }
    if (project.retention_due_date) update.retention_due_date = project.retention_due_date
  }
  const { error } = await supabase.from(tableFor(ref.source)).update(update).eq('id', ref.id)
  if (error) throw new Error(error.message)
  await recalcPayments(ref)
}

/** Po zmianie daty w projekcie przenosi ją na wszystkie jego faktury. */
export async function syncProjectDueDate(project: Project) {
  const supabase = createServiceRoleClient()
  await Promise.all([
    supabase
      .from('sales_invoices')
      .update({ retention_due_date: project.retention_due_date })
      .eq('project_id', project.id),
    supabase
      .from('ksef_imported_invoices')
      .update({ retention_due_date: project.retention_due_date })
      .eq('project_id', project.id),
  ])
}

/**
 * Projekt wybrany przy wystawianiu faktury w aplikacji.
 * projectId undefined: bez zmian; null/'': odpina; id: przypina (projekt musi być tej samej firmy).
 */
export async function applyInvoiceProject(invoiceId: string, companyId: string, projectId: unknown) {
  if (projectId === undefined) return
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('sales_invoices').select('project_id').eq('id', invoiceId).maybeSingle()
  if (!inv) return
  const wanted = typeof projectId === 'string' && projectId ? projectId : null
  if ((inv.project_id ?? null) === wanted) return
  const ref: InvoiceRef = { source: 'app', id: invoiceId }
  if (!wanted) return assignInvoiceToProject(ref, null)
  const { data: project } = await supabase.from('projects').select('*').eq('id', wanted).maybeSingle()
  if (!project || project.company_id !== companyId) return
  await assignInvoiceToProject(ref, project as Project)
}

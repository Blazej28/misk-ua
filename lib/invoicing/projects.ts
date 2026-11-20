import { createServiceRoleClient } from '@/lib/supabase/server'
import { addYearsMonths, paymentSummary, recalcPayments, tableFor, toTarget, TARGET_COLUMNS, type InvoiceRef, type PaymentTarget } from './payments'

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
  created_at: string
}

const round2 = (n: number) => Math.round(n * 100) / 100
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
    retention_due_date: end_date && (reminder_years || reminder_months) ? addYearsMonths(end_date, reminder_years, reminder_months) : null,
    status: ['active', 'finished', 'settled'].includes(String(body.status)) ? String(body.status) : 'active',
    notes: textOrNull(body.notes, 2000),
  }
}

/** Wszystkie faktury projektu (z aplikacji i z KSeF) z rozbiciem kwot. */
export async function projectInvoices(projectIds: string[]) {
  if (!projectIds.length) return [] as (PaymentTarget & { summary: ReturnType<typeof paymentSummary> })[]
  const supabase = createServiceRoleClient()
  const [app, ksef] = await Promise.all([
    supabase.from('sales_invoices').select(TARGET_COLUMNS.app).in('project_id', projectIds).neq('status', 'cancelled').neq('kind', 'PRO'),
    supabase.from('ksef_imported_invoices').select(TARGET_COLUMNS.ksef).in('project_id', projectIds),
  ])
  return [
    ...(app.data ?? []).map(r => toTarget('app', r)),
    ...(ksef.data ?? []).map(r => toTarget('ksef', r)),
  ]
    .map(t => ({ ...t, summary: paymentSummary(t) }))
    .sort((a, b) => String(a.issue_date).localeCompare(String(b.issue_date)))
}

export function projectTotals(invoices: { summary: ReturnType<typeof paymentSummary> }[]) {
  const sum = (k: keyof ReturnType<typeof paymentSummary>) => round2(invoices.reduce((s, i) => s + Number(i.summary[k]), 0))
  return {
    count: invoices.length,
    gross: sum('gross'),
    paid: sum('paid'),
    remainingNow: sum('remainingNow'),
    retention: sum('retention'),
    retentionHeld: sum('retentionHeld'),
    remaining: sum('remaining'),
  }
}

/**
 * Przypisuje fakturę do projektu (albo odpina przy projectId = null).
 * Gdy projekt ma procent kaucji, a faktura jeszcze nie ma kaucji, liczy ją z brutto.
 * Data zwrotu kaucji faktury idzie za datą z projektu.
 */
export async function assignInvoiceToProject(ref: InvoiceRef, project: Project | null) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from(tableFor(ref.source)).select(TARGET_COLUMNS[ref.source]).eq('id', ref.id).maybeSingle()
  if (!data) throw new Error('Nie znaleziono faktury')
  const t = toTarget(ref.source, data)
  const update: Record<string, unknown> = { project_id: project?.id ?? null }
  if (project) {
    if (t.retention_amount <= 0 && project.retention_percent) {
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
    supabase.from('sales_invoices').update({ retention_due_date: project.retention_due_date }).eq('project_id', project.id),
    supabase.from('ksef_imported_invoices').update({ retention_due_date: project.retention_due_date }).eq('project_id', project.id),
  ])
}

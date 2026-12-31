import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { paymentSummary, toTarget, TARGET_COLUMNS, parseRef } from '@/lib/invoicing/payments'
import {
  assignInvoiceToProject,
  costTotals,
  expenseTotals,
  projectCosts,
  projectExpenses,
  projectFields,
  projectInvoices,
  projectTotals,
  syncProjectDueDate,
  type Project,
} from '@/lib/invoicing/projects'
import { syncContractDueDates } from '@/lib/invoicing/contracts'
import { journalCostTotals } from '@/lib/site-workers/service'
import { projectWzAccruals } from '@/lib/purchases/wz-server'
import { parentError } from '@/lib/projects/parts'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

async function loadProject(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('projects').select('*').eq('id', id).maybeSingle()
  return data as Project | null
}

/** GET /api/projects/[id] — projekt, jego faktury i faktury sprzedaży bez projektu (do dołączenia). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProject(id)
  if (!p) return apiError(404, 'project_not_found')
  const g = await guardCompany(p.company_id, undefined, undefined, 'projects')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [invoices, costs, expenses] = await Promise.all([
    projectInvoices([id]),
    projectCosts([id]),
    projectExpenses([id]),
  ])
  const [app, ksef] = await Promise.all([
    supabase
      .from('sales_invoices')
      .select(TARGET_COLUMNS.app)
      .eq('company_id', p.company_id)
      .eq('status', 'issued')
      .neq('kind', 'PRO')
      .is('project_id', null)
      .order('issue_date', { ascending: false })
      .limit(300),
    supabase
      .from('ksef_imported_invoices')
      .select(TARGET_COLUMNS.ksef)
      .eq('company_id', p.company_id)
      .eq('subject_type', 'Subject1')
      .is('project_id', null)
      .order('issue_date', { ascending: false })
      .limit(300),
  ])
  const available = [
    ...(app.data ?? []).map(r => toTarget('app', r)),
    ...(ksef.data ?? []).map(r => toTarget('ksef', r)),
  ]
    .map(t => ({ ...t, summary: paymentSummary(t) }))
    .sort((a, b) => String(b.issue_date).localeCompare(String(a.issue_date)))
  // Koszty z dziennika budowy (moduł „Pracownicy na budowach”): robocizna i rachunki przeniesione do kosztów
  // (tylko dla osób z dostępem do „Pracownicy na budowach” – Księgowa domyślnie ich nie widzi)
  const seesJournal = !(await guardCompany(p.company_id, undefined, 'site_workers', 'site_workers')).error
  const journal = seesJournal ? ((await journalCostTotals([id])).get(id) ?? null) : null
  // Materiał z WZ od dostawców czekających na fakturę (osobno – nie wchodzi w koszty, żeby nie liczyć go drugi raz z faktury)
  const wzPending = (await projectWzAccruals([id]).catch(() => new Map())).get(id) ?? null
  const { data: parent } = p.parent_id
    ? await supabase.from('projects').select('id, name').eq('id', p.parent_id).maybeSingle()
    : { data: null }
  return NextResponse.json({
    project: p,
    parent,
    invoices,
    totals: projectTotals(invoices),
    costs,
    costTotals: costTotals(costs),
    expenses,
    expenseTotals: expenseTotals(expenses),
    journal,
    wzPending,
    available,
  })
}

/**
 * PUT /api/projects/[id]
 *  - pola projektu (jak przy POST /api/projects), albo
 *  - { add: [{source,id}], remove: [{source,id}] } — dołączanie / odpinanie faktur.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProject(id)
  if (!p) return apiError(404, 'project_not_found')
  const g = await guardCompany(p.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const supabase = createServiceRoleClient()
  try {
    if (Array.isArray(body.add) || Array.isArray(body.remove)) {
      for (const r of (body.add as { source: unknown; id: unknown }[]) ?? []) {
        const ref = parseRef(r?.source, r?.id)
        if (!ref || ref.source === 'archive') continue
        const { data } = await supabase
          .from(ref.source === 'app' ? 'sales_invoices' : 'ksef_imported_invoices')
          .select('*')
          .eq('id', ref.id)
          .maybeSingle()
        if (data?.company_id !== p.company_id) continue
        if (ref.source === 'ksef' && data.subject_type !== 'Subject1') continue
        await assignInvoiceToProject(ref, p)
      }
      for (const r of (body.remove as { source: unknown; id: unknown }[]) ?? []) {
        const ref = parseRef(r?.source, r?.id)
        if (!ref || ref.source === 'archive') continue
        const { data } = await supabase
          .from(ref.source === 'app' ? 'sales_invoices' : 'ksef_imported_invoices')
          .select('company_id, project_id')
          .eq('id', ref.id)
          .maybeSingle()
        if (data?.project_id !== p.id) continue
        await assignInvoiceToProject(ref, null)
      }
      return NextResponse.json({ ok: true })
    }
    if (body.parent_id && body.parent_id !== p.parent_id) {
      const wrong = await parentError(p.company_id, body.parent_id, id)
      if (wrong) return NextResponse.json({ error: wrong }, { status: 400 })
    }
    const fields = projectFields({ ...p, ...body })
    const dueChanged = fields.retention_due_date !== p.retention_due_date
    const { data, error } = await supabase
      .from('projects')
      .update({
        ...fields,
        ...(dueChanged ? { reminder_sent_at: null } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single()
    if (error) return dbError(error.message)
    if (dueChanged) await syncProjectDueDate(data as Project)
    if (fields.end_date !== p.end_date) await syncContractDueDates(data as Project)
    return NextResponse.json({ project: data })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** DELETE /api/projects/[id] — usuwa projekt; faktury zostają (bez projektu). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProject(id)
  if (!p) return apiError(404, 'project_not_found')
  const g = await guardCompany(p.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('projects').delete().eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

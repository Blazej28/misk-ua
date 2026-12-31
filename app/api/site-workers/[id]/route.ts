import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { assignmentHistory, moveWorker, siteDbError, WORKER_COLUMNS, type SiteWorker } from '@/lib/site-workers/service'
import { siteEmployeeInCompany, workerFields } from '@/lib/site-workers/input'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('site_workers').select(WORKER_COLUMNS).eq('id', id).maybeSingle()
  return data as SiteWorker | null
}

/** GET /api/site-workers/[id] — pracownik z historią przypisań do budów. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const w = await load(id)
  if (!w) return apiError(404, 'employee_not_found')
  const g = await guardCompany(w.company_id, undefined, 'site_workers', 'site_workers')
  if (g.error) return g.error
  return NextResponse.json({ worker: w, assignments: await assignmentHistory(id) })
}

/** PATCH /api/site-workers/[id] — body { name?, phone?, kind?, hourly_rate?, note?, active? } */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const w = await load(id)
  if (!w) return apiError(404, 'employee_not_found')
  const g = await guardCompany(w.company_id, undefined, 'site_workers', 'site_workers', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const f = workerFields(body, true)
  if ('error' in f) return NextResponse.json({ error: f.error }, { status: 400 })
  if (!(await siteEmployeeInCompany(w.company_id, f.fields.employee_id))) {
    return NextResponse.json({ error: 'Wybrana osoba nie należy do tej firmy' }, { status: 400 })
  }
  if (typeof body.active === 'boolean') f.fields.active = body.active
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('site_workers')
    .update({ ...f.fields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select(WORKER_COLUMNS)
    .single()
  if (error) {
    const dup = /uq_site_workers_company_phone|duplicate key/i.test(error.message)
    return NextResponse.json(
      { error: dup ? 'Ten numer jest już na liście pracowników tej firmy' : siteDbError(safeErrorText(error.message)) },
      { status: dup ? 409 : 500 },
    )
  }
  // Pracownik, który już nie pracuje: zamykamy jego przypisanie do budowy
  if (body.active === false) await moveWorker(w.company_id, [id], null, g.user.id)
  return NextResponse.json({ worker: data })
}

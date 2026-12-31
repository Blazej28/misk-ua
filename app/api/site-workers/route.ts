import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { listWorkers, moveWorker, siteDbError, WORKER_COLUMNS } from '@/lib/site-workers/service'
import { siteEmployeeInCompany, workerFields } from '@/lib/site-workers/input'
import { COMPANY } from '@/lib/company/info'
import { projectRoleNames } from '@/lib/site-workers/roles-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/site-workers?company_id=…[&inactive=1] — pracownicy na budowach z bieżącą budową i godzinami w tym miesiącu. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'site_workers', 'site_workers')
  if (g.error) return g.error
  try {
    const supabase = createServiceRoleClient()
    const [workers, { data: projects }, { count }, roles] = await Promise.all([
      listWorkers(companyId!, request.nextUrl.searchParams.get('inactive') === '1'),
      supabase.from('projects').select('id, name, status').eq('company_id', companyId!).order('name'),
      supabase
        .from('site_work_entries')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId!)
        .is('project_id', null)
        .eq('status', 'new'),
      projectRoleNames(companyId!),
    ])
    return NextResponse.json({
      workers,
      projects: projects ?? [],
      roles,
      unassigned: count ?? 0,
      misk_whatsapp: COMPANY.whatsappHref,
    })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** POST /api/site-workers — body { company_id, name, phone, kind, hourly_rate?, note?, project_id? } */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, undefined, 'site_workers', 'site_workers', true)
  if (g.error) return g.error
  const f = workerFields(body)
  if ('error' in f) return NextResponse.json({ error: f.error }, { status: 400 })
  if (!(await siteEmployeeInCompany(companyId!, f.fields.employee_id))) {
    return NextResponse.json({ error: 'Wybrana osoba nie należy do tej firmy' }, { status: 400 })
  }
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('site_workers')
    .insert({ company_id: companyId, ...f.fields, created_by: g.user.id })
    .select(WORKER_COLUMNS)
    .single()
  if (error) {
    const dup = /uq_site_workers_company_phone|duplicate key/i.test(error.message)
    return NextResponse.json(
      { error: dup ? 'Ten numer jest już na liście pracowników tej firmy' : siteDbError(safeErrorText(error.message)) },
      { status: dup ? 409 : 500 },
    )
  }
  // Wybrany z bazy (Kadry / pracownicy / kontrahenci) bez numeru: zapisujemy numer także tam, żeby następnym razem uzupełnił się sam
  const src =
    typeof body.source === 'string'
      ? (
          { hr: 'attendance_workers', employee: 'employees', contractor: 'invoice_contractors' } as Record<
            string,
            string
          >
        )[body.source]
      : null
  if (src && typeof body.employee_id === 'string' && f.fields.phone) {
    await supabase
      .from(src)
      .update({ phone: f.fields.phone })
      .eq('id', body.employee_id)
      .eq('company_id', companyId!)
      .is('phone', null)
  }
  if (typeof body.project_id === 'string' && body.project_id) {
    const { data: p } = await supabase
      .from('projects')
      .select('id')
      .eq('id', body.project_id)
      .eq('company_id', companyId!)
      .maybeSingle()
    if (p) await moveWorker(companyId!, [data.id as string], p.id as string, g.user.id)
  }
  return NextResponse.json({ worker: data })
}

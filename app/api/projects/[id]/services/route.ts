import { NextRequest, NextResponse } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { serviceFields } from '@/lib/it-projects/core'
import {
  apiKeyColumns,
  canEditProject,
  canManageSecrets,
  fillFixedCosts,
  loadProjectServices,
  syncService,
  toServiceView,
  type ServiceRow,
} from '@/lib/it-projects/server'
import { demoOutboundBlocked } from '@/lib/demo/outbound'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

type Params = { params: Promise<{ id: string }> }

async function companyOf(projectId: string): Promise<string | null> {
  const { data } = await createServiceRoleClient()
    .from('projects')
    .select('company_id')
    .eq('id', projectId)
    .maybeSingle()
  return (data?.company_id as string | undefined) ?? null
}

/** GET /api/projects/[id]/services — usługi projektu informatycznego z kosztami miesięcznymi; nazwy kluczy tylko dla administratora. */
export async function GET(_request: NextRequest, { params }: Params) {
  const { id } = await params
  const companyId = await companyOf(id)
  if (!companyId) return apiError(404, 'project_not_found')
  const g = await guardCompany(companyId, undefined, undefined, 'projects')
  if (g.error) return g.error
  try {
    const [canEdit, secrets] = await Promise.all([canEditProject(companyId), canManageSecrets(companyId, g.access)])
    return NextResponse.json(await loadProjectServices(id, { canEdit, secrets }))
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** POST /api/projects/[id]/services — nowa usługa (pola serviceFields + api_key przy „Pobieraj automatycznie”). */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params
  const companyId = await companyOf(id)
  if (!companyId) return apiError(404, 'project_not_found')
  const g = await guardCompany(companyId, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const r = serviceFields(body)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
  const auto = r.fields.cost_mode === 'auto'
  if (auto) {
    if (await demoOutboundBlocked(companyId))
      return NextResponse.json({ error: 'W demo nie łączymy się z prawdziwymi kontami' }, { status: 403 })
    if (!(await canManageSecrets(companyId, g.access)))
      return NextResponse.json({ error: 'Klucz dodaje tylko właściciel albo administrator firmy' }, { status: 403 })
  }
  try {
    const key = auto ? apiKeyColumns(body.api_key) : null
    if (auto && !key) return NextResponse.json({ error: 'Wklej klucz do pobierania kosztów' }, { status: 400 })
    const { data, error } = await createServiceRoleClient()
      .from('project_services')
      .insert({ ...r.fields, ...key, project_id: id, company_id: companyId, created_by: g.user.id })
      .select('*')
      .single()
    if (error) return dbError(error.message)
    const row = data as ServiceRow
    await fillFixedCosts(row, g.user.id)
    const sync = auto ? await syncService(row) : null
    return NextResponse.json({ service: toServiceView(row), sync })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

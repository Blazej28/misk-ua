import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { moveWorker } from '@/lib/site-workers/service'
import { resolveProjectRole } from '@/lib/site-workers/roles-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * POST /api/site-workers/move — body { company_id, worker_ids: string[], project_id: string | null, role_name?: string | null }
 * (project_id null = zdejmij z budowy; role_name – rola na projekcie, opis bez uprawnień; brak pola = bez zmiany roli)
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, undefined, 'site_workers', 'site_workers', true)
  if (g.error) return g.error
  const ids = Array.isArray(body.worker_ids)
    ? body.worker_ids.filter((x): x is string => typeof x === 'string').slice(0, 500)
    : []
  if (!ids.length) return NextResponse.json({ error: 'Wybierz pracowników' }, { status: 400 })
  const supabase = createServiceRoleClient()
  // Tylko pracownicy i budowa tej firmy
  const { data: ws } = await supabase.from('site_workers').select('id').eq('company_id', companyId!).in('id', ids)
  const own = (ws ?? []).map(w => w.id as string)
  if (!own.length) return NextResponse.json({ error: 'Nie znaleziono pracowników' }, { status: 404 })
  let projectId: string | null = null
  if (typeof body.project_id === 'string' && body.project_id) {
    const { data: p } = await supabase
      .from('projects')
      .select('id')
      .eq('id', body.project_id)
      .eq('company_id', companyId!)
      .maybeSingle()
    if (!p) return NextResponse.json({ error: 'Nie znaleziono budowy' }, { status: 404 })
    projectId = p.id as string
  }
  try {
    const role =
      !projectId || !('role_name' in body)
        ? undefined
        : typeof body.role_name === 'string' && body.role_name.trim()
          ? await resolveProjectRole(companyId!, body.role_name)
          : null
    await moveWorker(companyId!, own, projectId, g.user.id, role)
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
  return NextResponse.json({ ok: true, moved: own.length })
}

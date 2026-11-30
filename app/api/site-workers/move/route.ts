import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { moveWorker } from '@/lib/site-workers/service'

export const dynamic = 'force-dynamic'

/** POST /api/site-workers/move — body { company_id, worker_ids: string[], project_id: string | null } (null = zdejmij z budowy) */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, undefined, 'site_workers', 'site_workers')
  if (g.error) return g.error
  const ids = Array.isArray(body.worker_ids) ? body.worker_ids.filter((x): x is string => typeof x === 'string').slice(0, 500) : []
  if (!ids.length) return NextResponse.json({ error: 'Wybierz pracowników' }, { status: 400 })
  const supabase = createServiceRoleClient()
  // Tylko pracownicy i budowa tej firmy
  const { data: ws } = await supabase.from('site_workers').select('id').eq('company_id', companyId!).in('id', ids)
  const own = (ws ?? []).map(w => w.id as string)
  if (!own.length) return NextResponse.json({ error: 'Nie znaleziono pracowników' }, { status: 404 })
  let projectId: string | null = null
  if (typeof body.project_id === 'string' && body.project_id) {
    const { data: p } = await supabase.from('projects').select('id').eq('id', body.project_id).eq('company_id', companyId!).maybeSingle()
    if (!p) return NextResponse.json({ error: 'Nie znaleziono budowy' }, { status: 404 })
    projectId = p.id as string
  }
  try {
    await moveWorker(companyId!, own, projectId, g.user.id)
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
  return NextResponse.json({ ok: true, moved: own.length })
}

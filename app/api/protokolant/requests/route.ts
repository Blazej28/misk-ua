import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireWriter } from '@/lib/invoicing/site-protocols-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/**
 * POST /api/protokolant/requests { company_id, project_name, note? } — protokolant prosi firmę o dostęp do projektu (budowy).
 * Protokolant nie widzi listy projektów firmy: wpisuje nazwę budowy, a firma przypisuje projekt albo go zakłada.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const w = await requireWriter(companyId)
  if ('error' in w) return w.error
  const projectName = str(body.project_name, 200)
  if (!projectName) return NextResponse.json({ error: 'Wpisz nazwę projektu lub budowy' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { count } = await supabase
    .from('protocol_project_requests')
    .select('id', { count: 'exact', head: true })
    .eq('writer_id', w.writer.id)
    .eq('status', 'pending')
  if ((count ?? 0) >= 10)
    return NextResponse.json({ error: 'Masz już 10 próśb czekających na decyzję firmy' }, { status: 429 })
  const { data, error } = await supabase
    .from('protocol_project_requests')
    .insert({ company_id: companyId, writer_id: w.writer.id, project_name: projectName, note: str(body.note, 1000) })
    .select('id')
    .single()
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ id: data.id })
}

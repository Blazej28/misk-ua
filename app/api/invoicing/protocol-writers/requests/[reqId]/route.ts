import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { projectFields } from '@/lib/invoicing/projects'

export const dynamic = 'force-dynamic'

/**
 * POST /api/invoicing/protocol-writers/requests/[reqId] — decyzja w sprawie prośby protokolanta o dostęp do projektu.
 *  { decision: 'approve', project_id } — przypisuje istniejący projekt firmy
 *  { decision: 'approve', create: true } — zakłada projekt o nazwie z prośby i go przypisuje
 *  { decision: 'reject' } — odrzuca prośbę
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ reqId: string }> }) {
  const { reqId } = await params
  if (!/^[0-9a-f-]{36}$/i.test(reqId)) return apiError(404, 'request_not_found')
  const supabase = createServiceRoleClient()
  const { data: req } = await supabase
    .from('protocol_project_requests')
    .select('id, company_id, writer_id, project_name, status')
    .eq('id', reqId)
    .maybeSingle()
  if (!req) return apiError(404, 'request_not_found')
  const g = await guardCompany(req.company_id as string, 'invoices', undefined, 'site_protocols', true)
  if (g.error) return g.error
  if (req.status !== 'pending')
    return NextResponse.json({ error: 'Ta prośba została już rozpatrzona' }, { status: 409 })
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const now = new Date().toISOString()

  if (body.decision === 'reject') {
    const { error } = await supabase
      .from('protocol_project_requests')
      .update({ status: 'rejected', decided_at: now, decided_by: g.user.id })
      .eq('id', reqId)
      .eq('status', 'pending')
    if (error) return dbError(error.message)
    return NextResponse.json({ ok: true })
  }
  if (body.decision !== 'approve') return NextResponse.json({ error: 'Nieznana decyzja' }, { status: 400 })

  const { data: writer } = await supabase
    .from('protocol_writers')
    .select('id, company_id, status, defaults')
    .eq('id', req.writer_id)
    .maybeSingle()
  if (!writer || writer.status === 'revoked' || writer.company_id !== req.company_id)
    return NextResponse.json({ error: 'Ten protokolant nie ma już dostępu' }, { status: 409 })

  let projectId: string | null = null
  if (body.create === true) {
    const d = (writer.defaults ?? {}) as Record<string, unknown>
    const { data: created, error } = await supabase
      .from('projects')
      .insert({
        company_id: req.company_id,
        ...projectFields({
          name: req.project_name,
          buyer_name: d.client_name,
          buyer_nip: d.client_nip,
          contract_number: d.contract_number,
        }),
        created_by: g.user.id,
      })
      .select('id')
      .single()
    if (error || !created) return dbError(error?.message ?? 'Nie udało się założyć projektu')
    projectId = created.id as string
  } else if (typeof body.project_id === 'string' && /^[0-9a-f-]{36}$/i.test(body.project_id)) {
    const { data: p } = await supabase
      .from('projects')
      .select('id')
      .eq('id', body.project_id)
      .eq('company_id', req.company_id)
      .maybeSingle()
    if (!p) return apiError(404, 'project_not_found')
    projectId = p.id as string
  } else {
    return NextResponse.json({ error: 'Wybierz projekt albo załóż nowy' }, { status: 400 })
  }

  const { error: e1 } = await supabase
    .from('protocol_writer_projects')
    .upsert(
      { writer_id: writer.id, project_id: projectId, company_id: req.company_id, created_by: g.user.id },
      { onConflict: 'writer_id,project_id', ignoreDuplicates: true },
    )
  if (e1) return dbError(e1.message)
  const { error: e2 } = await supabase
    .from('protocol_project_requests')
    .update({ status: 'approved', project_id: projectId, decided_at: now, decided_by: g.user.id })
    .eq('id', reqId)
  if (e2) return dbError(e2.message)
  return NextResponse.json({ ok: true, project_id: projectId })
}

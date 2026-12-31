import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { migration160Error } from '@/lib/db-missing-160'

export const dynamic = 'force-dynamic'

/** PATCH { action: 'confirm' } – potwierdza protokół (data i osoba); DELETE – usuwa szkic. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: h, error } = await supabase
    .from('document_handovers')
    .select('id, company_id, status')
    .eq('id', id)
    .maybeSingle()
  if (error) return migration160Error(error)!
  if (!h) return apiError(404, 'protocol_not_found')
  const g = await requireCompanyAccess(h.company_id, { view: 'documents', write: true })
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { action?: string }
  if (body.action !== 'confirm') return apiError(400, 'unknown_operation')
  const { error: e2 } = await supabase
    .from('document_handovers')
    .update({ status: 'confirmed', confirmed_at: new Date().toISOString(), confirmed_by: g.access.user.id })
    .eq('id', id)
  if (e2) return migration160Error(e2)!
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: h, error } = await supabase
    .from('document_handovers')
    .select('id, company_id, status')
    .eq('id', id)
    .maybeSingle()
  if (error) return migration160Error(error)!
  if (!h) return apiError(404, 'protocol_not_found')
  const g = await requireCompanyAccess(h.company_id, { view: 'documents', write: true })
  if (g.error) return g.error
  if (h.status === 'confirmed')
    return NextResponse.json({ error: 'Potwierdzonego protokołu nie można usunąć' }, { status: 409 })
  const { error: e2 } = await supabase.from('document_handovers').delete().eq('id', id)
  if (e2) return migration160Error(e2)!
  return NextResponse.json({ ok: true })
}

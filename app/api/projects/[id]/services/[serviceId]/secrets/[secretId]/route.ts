import { NextRequest, NextResponse } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { projectServiceSealer } from '@/lib/it-projects/secret'
import { canManageSecrets, loadService } from '@/lib/it-projects/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string; serviceId: string; secretId: string }> }

const noAccess = () =>
  NextResponse.json({ error: 'Klucze widzi tylko właściciel albo administrator firmy' }, { status: 403 })

/** POST …/secrets/[secretId] — „Pokaż”: odszyfrowana wartość; zapisuje, kto i kiedy ją zobaczył. */
export async function POST(_request: NextRequest, { params }: Params) {
  const { id, serviceId, secretId } = await params
  const s = await loadService(id, serviceId)
  if (!s) return apiError(404, 'not_found')
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  if (!(await canManageSecrets(s.company_id, g.access))) return noAccess()
  const { data } = await createServiceRoleClient()
    .from('project_service_secrets')
    .select('id, value_enc')
    .eq('id', secretId)
    .eq('service_id', s.id)
    .maybeSingle()
  if (!data) return apiError(404, 'not_found')
  try {
    const value = projectServiceSealer.open(data.value_enc as string)
    const { error } = await createServiceRoleClient()
      .from('project_service_secrets')
      .update({ last_shown_at: new Date().toISOString(), last_shown_by: g.user.id })
      .eq('id', data.id)
    if (error) return dbError(error.message)
    return NextResponse.json({ value }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Nie udało się odszyfrować klucza' }, { status: 500 })
  }
}

/** DELETE …/secrets/[secretId] — usuwa klucz. */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id, serviceId, secretId } = await params
  const s = await loadService(id, serviceId)
  if (!s) return apiError(404, 'not_found')
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  if (!(await canManageSecrets(s.company_id, g.access))) return noAccess()
  const { error } = await createServiceRoleClient()
    .from('project_service_secrets')
    .delete()
    .eq('id', secretId)
    .eq('service_id', s.id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

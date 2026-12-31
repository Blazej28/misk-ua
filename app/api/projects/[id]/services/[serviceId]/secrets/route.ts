import { NextRequest, NextResponse } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { projectServiceSealer } from '@/lib/it-projects/secret'
import { canManageSecrets, loadService } from '@/lib/it-projects/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

/** POST …/secrets — nowy klucz albo hasło { label, value }; w bazie tylko zaszyfrowane. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; serviceId: string }> }) {
  const { id, serviceId } = await params
  const s = await loadService(id, serviceId)
  if (!s) return apiError(404, 'not_found')
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  if (!(await canManageSecrets(s.company_id, g.access)))
    return NextResponse.json({ error: 'Klucze widzi tylko właściciel albo administrator firmy' }, { status: 403 })
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const label = typeof body.label === 'string' ? body.label.trim().slice(0, 100) : ''
  const value = typeof body.value === 'string' ? body.value.trim() : ''
  if (!label || !value) return NextResponse.json({ error: 'Podaj nazwę i wartość klucza' }, { status: 400 })
  if (value.length > 10_000) return NextResponse.json({ error: 'Klucz jest za długi' }, { status: 400 })
  try {
    const { data, error } = await createServiceRoleClient()
      .from('project_service_secrets')
      .insert({
        company_id: s.company_id,
        service_id: s.id,
        label,
        value_enc: projectServiceSealer.seal(value),
        created_by: g.user.id,
      })
      .select('id, service_id, label, created_at, last_shown_at')
      .single()
    if (error) return dbError(error.message)
    return NextResponse.json({ secret: data })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

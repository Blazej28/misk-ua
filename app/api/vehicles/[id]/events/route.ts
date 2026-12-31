import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { cleanEventInput } from '@/lib/vehicles/input'
import { applyServiceEvent, documentFields } from '@/lib/vehicles/apply'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

/** POST /api/vehicles/[id]/events — ręczny wpis: tankowanie, olej, przegląd, serwis, opony, inny koszt. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('vehicles', id, { permission: 'documents', module: 'vehicles', write: true })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const { fields, error: invalid } = cleanEventInput(b, false)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const supabase = createServiceRoleClient()
  if (b.document_id !== undefined) {
    const df = await documentFields(String(g.companyId), b.document_id)
    if (!df) return apiError(400, 'document_not_found')
    Object.assign(fields, df)
  }
  const { data, error } = await supabase
    .from('vehicle_events')
    .insert({
      ...fields,
      status: 'done',
      vehicle_id: id,
      company_id: g.companyId,
      source: 'manual',
      created_by: g.access.user.id,
    })
    .select('*')
    .single()
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  await applyServiceEvent(id, data, typeof b.next_inspection_date === 'string' ? b.next_inspection_date : null)
  return NextResponse.json({ event: data })
}

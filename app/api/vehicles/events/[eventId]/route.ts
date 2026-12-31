import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { cleanEventInput } from '@/lib/vehicles/input'
import { applyServiceEvent, documentFields } from '@/lib/vehicles/apply'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

type Ctx = { params: Promise<{ eventId: string }> }

/** PATCH /api/vehicles/events/[eventId] — poprawki wpisu (np. przebieg odczytany przez AI) albo przypisanie auta. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { eventId } = await params
  const g = await requireRowCompanyAccess('vehicle_events', eventId, {
    permission: 'documents',
    module: 'vehicles',
    write: true,
  })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const { fields, error: invalid } = cleanEventInput(b, true)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const supabase = createServiceRoleClient()
  if (b.document_id !== undefined) {
    const df = await documentFields(String(g.companyId), b.document_id)
    if (!df) return apiError(400, 'document_not_found')
    Object.assign(fields, df)
  }
  if ('vehicle_id' in b) {
    if (b.vehicle_id === null) fields.vehicle_id = null
    else {
      const { data: v } = await supabase
        .from('vehicles')
        .select('company_id')
        .eq('id', String(b.vehicle_id))
        .maybeSingle()
      if (!v || v.company_id !== g.companyId) return apiError(400, 'car_not_found')
      fields.vehicle_id = String(b.vehicle_id)
    }
  }
  const { data, error } = await supabase
    .from('vehicle_events')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', eventId)
    .select('*')
    .single()
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  if (data.vehicle_id && data.status === 'done') await applyServiceEvent(data.vehicle_id, data, null)
  // Paragon / faktura idą za autem
  if (fields.vehicle_id) {
    if (data.document_id)
      await supabase.from('documents').update({ vehicle_id: fields.vehicle_id }).eq('id', data.document_id)
    if (data.ksef_invoice_id)
      await supabase
        .from('ksef_imported_invoices')
        .update({ vehicle_id: fields.vehicle_id })
        .eq('id', data.ksef_invoice_id)
  }
  return NextResponse.json({ event: data })
}

/** DELETE — usuwa wpis z historii auta. Paragon w „Moje dokumenty” i faktura z KSeF zostają. */
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { eventId } = await params
  const g = await requireRowCompanyAccess('vehicle_events', eventId, {
    permission: 'documents',
    module: 'vehicles',
    write: true,
  })
  if (g.error) return g.error
  const { error } = await createServiceRoleClient().from('vehicle_events').delete().eq('id', eventId)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}

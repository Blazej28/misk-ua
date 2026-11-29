import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { cleanLeaseInput } from '@/lib/vehicles/input'
import { linkLeaseInvoices } from '@/lib/vehicles/lease-server'

type Ctx = { params: Promise<{ leaseId: string }> }

/** PATCH /api/vehicles/leases/[leaseId] — zmiana umowy (też „wykupione”); ponownie dopasowuje faktury. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { leaseId } = await params
  const g = await requireRowCompanyAccess('vehicle_leases', leaseId, { permission: 'finance', module: 'vehicles' })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const { fields, error: invalid } = cleanLeaseInput(b, true)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const supabase = createServiceRoleClient()
  if (fields.document_id) {
    const { data: doc } = await supabase.from('documents').select('id').eq('id', String(fields.document_id)).eq('company_id', g.companyId!).maybeSingle()
    if (!doc) fields.document_id = null
  }
  // Nowy termin końca → przypomnienie może przyjść ponownie
  if ('end_date' in fields || 'start_date' in fields || 'installments_count' in fields) fields.end_reminder_sent_at = null
  const { data, error } = await supabase.from('vehicle_leases').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', leaseId).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const linked = await linkLeaseInvoices(String(g.companyId)).catch(() => ({ checked: 0, linked: 0 }))
  return NextResponse.json({ lease: data, linked: linked.linked })
}

/** DELETE /api/vehicles/leases/[leaseId] — usuwa umowę (faktury zostają w systemie i przy aucie). */
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { leaseId } = await params
  const g = await requireRowCompanyAccess('vehicle_leases', leaseId, { permission: 'finance', module: 'vehicles' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('vehicle_leases').delete().eq('id', leaseId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

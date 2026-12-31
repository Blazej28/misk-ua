import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { cleanLeaseInput } from '@/lib/leases/input'
import { keepOwnRefs } from '@/lib/leases/refs'
import { linkLeaseInvoices } from '@/lib/leases/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

type Ctx = { params: Promise<{ id: string }> }

/** PATCH /api/leases/[id] — zmiana umowy (też „wykupione”); ponownie dopasowuje faktury. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('leases', id, { permission: 'fleet', module: 'leases', write: true })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const { fields, error: invalid } = cleanLeaseInput(b, true)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const supabase = createServiceRoleClient()
  await keepOwnRefs(supabase, String(g.companyId), fields)
  // Nowy termin końca → przypomnienie może przyjść ponownie
  if ('end_date' in fields || 'start_date' in fields || 'installments_count' in fields)
    fields.end_reminder_sent_at = null
  const { data, error } = await supabase
    .from('leases')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single()
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  const linked = await linkLeaseInvoices(String(g.companyId)).catch(() => ({ checked: 0, linked: 0 }))
  return NextResponse.json({ lease: data, linked: linked.linked })
}

/** DELETE /api/leases/[id] — usuwa umowę (faktury zostają w systemie, auto zostaje przypięte do faktur). */
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('leases', id, { permission: 'fleet', module: 'leases', write: true })
  if (g.error) return g.error
  const { error } = await createServiceRoleClient().from('leases').delete().eq('id', id)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}

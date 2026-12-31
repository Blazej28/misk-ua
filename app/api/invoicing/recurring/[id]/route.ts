import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadSchedule, scheduleFields, usageCompanyError, weeklyVariableError } from '../shared'

export const dynamic = 'force-dynamic'

/** PUT — zmiana harmonogramu (np. wstrzymanie: { active: false }). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const s = await loadSchedule(id)
  if (!s) return apiError(404, 'schedule_not_found')
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'recurring', true)
  if (g.error) return g.error
  const f = scheduleFields((await request.json().catch(() => ({}))) as Record<string, unknown>, true)
  if ('error' in f) return NextResponse.json({ error: f.error }, { status: 400 })
  const weekly = weeklyVariableError({ ...s, ...f })
  if (weekly) return NextResponse.json({ error: weekly }, { status: 400 })
  const ue = await usageCompanyError(f)
  if (ue) return NextResponse.json({ error: ue }, { status: 403 })
  if (f.name === null) delete f.name
  const { data, error } = await createServiceRoleClient()
    .from('recurring_invoices')
    .update(f)
    .eq('id', id)
    .select()
    .single()
  if (error) return dbError(error.message)
  return NextResponse.json({ schedule: data })
}

/** DELETE — usuwa harmonogram (wystawione faktury zostają). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const s = await loadSchedule(id)
  if (!s) return apiError(404, 'schedule_not_found')
  const g = await guardCompany(s.company_id, 'invoices', undefined, 'recurring', true)
  if (g.error) return g.error
  const { error } = await createServiceRoleClient().from('recurring_invoices').delete().eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

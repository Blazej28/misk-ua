import { NextRequest, NextResponse } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { ST } from '@/lib/stamps/texts'
import { STAMP_BUCKET, STAMP_COLUMNS, loadStamp, parseIds, stampAccess, validMembers } from '@/lib/stamps/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const clean = (v: unknown, max = 120) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : undefined

async function managed(id: string) {
  const stamp = await loadStamp(createServiceRoleClient(), id)
  if (!stamp) return { error: jsonError(404, ST.errNoAccess) }
  const g = await stampAccess(stamp.company_id)
  if (g.error) return { error: g.error }
  if (!g.access.canManage) return { error: jsonError(403, ST.errManage) }
  return { stamp, access: g.access }
}

/** PATCH /api/stamps/[id] { label?, person_name?, person_function?, width_mm?, allowed_user_ids? } – Właściciel/Administrator. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const m = await managed((await params).id)
  if (m.error) return m.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  const label = clean(body.label)
  if (label) patch.label = label
  if (body.person_name !== undefined) patch.person_name = clean(body.person_name) || null
  if (body.person_function !== undefined) patch.person_function = clean(body.person_function) || null
  if (body.width_mm !== undefined) patch.width_mm = Math.min(150, Math.max(10, Number(body.width_mm) || 40))
  if (body.allowed_user_ids !== undefined)
    patch.allowed_user_ids = await validMembers(m.access.db, m.stamp.company_id, parseIds(body.allowed_user_ids))
  const { data, error } = await m.access.db
    .from('company_stamps')
    .update(patch)
    .eq('id', m.stamp.id)
    .select(STAMP_COLUMNS)
    .single()
  if (error || !data) return jsonError(safeErrorStatus(error?.message), safeErrorText(error?.message) ?? ST.errSave)
  return NextResponse.json({
    stamp: { ...data, can_use: ((data.allowed_user_ids as string[]) ?? []).includes(m.access.user.id) },
  })
}

/** DELETE /api/stamps/[id] – usuwa obraz z magazynu; wpis zostaje (historia podpisów), oznaczony jako usunięty. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const m = await managed((await params).id)
  if (m.error) return m.error
  const { error } = await m.access.db
    .from('company_stamps')
    .update({ deleted_at: new Date().toISOString(), deleted_by: m.access.user.id, allowed_user_ids: [] })
    .eq('id', m.stamp.id)
  if (error) return jsonError(500, error.message)
  if (m.stamp.storage_path) await m.access.db.storage.from(STAMP_BUCKET).remove([m.stamp.storage_path])
  return NextResponse.json({ success: true })
}

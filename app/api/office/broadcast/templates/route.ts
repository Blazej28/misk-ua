import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireAccountantPanel } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const clean = (v: unknown, max: number) =>
  String(v ?? '')
    .trim()
    .slice(0, max)
const UUID = /^[0-9a-f-]{36}$/

/** POST /api/office/broadcast/templates { id?, name, subject, body } – zapis własnego szablonu (nowy albo zmiana). */
export async function POST(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const name = clean(b.name, 120)
  const subject = clean(b.subject, 200)
  const body = clean(b.body, 10000)
  if (!name || !subject || !body) return jsonError(400, 'Szablon musi mieć nazwę, temat i treść')
  const db = createServiceRoleClient()
  const id = typeof b.id === 'string' && UUID.test(b.id) ? b.id : null
  const row = { name, subject, body, updated_at: new Date().toISOString() }
  const q = id
    ? db
        .from('office_broadcast_templates')
        .update(row)
        .eq('id', id)
        .eq('owner_user_id', u.user.id)
        .select('id')
        .maybeSingle()
    : db
        .from('office_broadcast_templates')
        .insert({ ...row, owner_user_id: u.user.id })
        .select('id')
        .single()
  const { data, error } = await q
  if (error)
    return jsonError(safeErrorStatus(error.message), safeErrorText(error.message) || 'Nie udało się zapisać szablonu')
  if (!data) return jsonError(404, 'Nie znaleziono szablonu')
  return NextResponse.json({ success: true, id: data.id })
}

/** DELETE /api/office/broadcast/templates?id= – usuwa własny szablon. */
export async function DELETE(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!UUID.test(id)) return jsonError(400, 'Brak szablonu')
  const { error } = await createServiceRoleClient()
    .from('office_broadcast_templates')
    .delete()
    .eq('id', id)
    .eq('owner_user_id', u.user.id)
  if (error) return jsonError(500, 'Nie udało się usunąć szablonu')
  return NextResponse.json({ success: true })
}

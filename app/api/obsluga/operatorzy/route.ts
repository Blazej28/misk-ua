import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { listOperators } from '@/lib/service-panel/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { addToMiskCompany, removeFromMiskCompany } from '@/lib/platform/misk-company-server'

export const dynamic = 'force-dynamic'

/** GET – osoby z dostępem do panelu „Obsługa programu MiSK”. */
export async function GET() {
  const g = await requireServiceAccess()
  if (g.error) return g.error
  try {
    return NextResponse.json({ operators: await listOperators(), can_manage: g.superAdmin })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** POST { email } – superadmin daje dostęp osobie z kontem w MiSK. */
export async function POST(request: NextRequest) {
  const g = await requireServiceAccess()
  if (g.error) return g.error
  if (!g.superAdmin) return jsonError(403, 'Dostęp nadaje tylko superadmin')
  const body = (await request.json().catch(() => ({}))) as { email?: unknown }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!email.includes('@')) return jsonError(400, 'Podaj adres e-mail konta w MiSK')
  const db = createServiceRoleClient()
  const { data: u } = await db.from('users').select('id, role').ilike('email', email).maybeSingle()
  if (!u) return jsonError(404, 'Nie ma konta z tym adresem e-mail')
  if (u.role === 'super_admin') return jsonError(400, 'Superadmin ma ten panel zawsze')
  const { error } = await db
    .from('misk_service_operators')
    .upsert({ user_id: String(u.id), added_by: g.user.id }, { onConflict: 'user_id' })
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  await addToMiskCompany(String(u.id))
  return NextResponse.json({ ok: true })
}

/** DELETE ?user_id= – superadmin odbiera dostęp. */
export async function DELETE(request: NextRequest) {
  const g = await requireServiceAccess()
  if (g.error) return g.error
  if (!g.superAdmin) return jsonError(403, 'Dostęp odbiera tylko superadmin')
  const id = request.nextUrl.searchParams.get('user_id') ?? ''
  if (!id) return apiError(400, 'person_missing')
  const db = createServiceRoleClient()
  const { error } = await db.from('misk_service_operators').delete().eq('user_id', id)
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  await removeFromMiskCompany(id)
  return NextResponse.json({ ok: true })
}

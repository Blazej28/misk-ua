import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { isMissingTable } from '@/lib/db-missing'
import { cleanLayouts } from '@/lib/pulpit/core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
const NO_STORE = { headers: { 'Cache-Control': 'no-store' } }

/** GET /api/user/pulpit – układ pulpitu zalogowanej osoby (null = domyślny). */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  const { data, error } = await createServiceRoleClient()
    .from('dashboard_layouts')
    .select('layout')
    .eq('user_id', u.user.id)
    .maybeSingle()
  if (error && !isMissingTable(error))
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  return NextResponse.json({ layout: data ? cleanLayouts(data.layout) : null }, NO_STORE)
}

/** PUT /api/user/pulpit { layout } – zapis kolejności, ukrycia i zwinięcia kart. */
export async function PUT(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = (await request.json().catch(() => null)) as { layout?: unknown } | null
  const { error } = await createServiceRoleClient()
    .from('dashboard_layouts')
    .upsert(
      { user_id: u.user.id, layout: cleanLayouts(body?.layout), updated_at: new Date().toISOString() },
      { onConflict: 'user_id' },
    )
  // Bez tabeli (migracja jeszcze nie weszła) układ zostaje w przeglądarce
  if (error && !isMissingTable(error))
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  return NextResponse.json({ ok: true }, NO_STORE)
}

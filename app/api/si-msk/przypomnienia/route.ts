import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser } from '@/lib/session'
import { cancelReminder, listReminders } from '@/lib/si-msk/reminders'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

async function me() {
  const u = await getSessionUser()
  return u && !u.previewBy ? u : null
}

/**
 * GET /api/si-msk/przypomnienia – przypomnienia MiSKi zalogowanej osoby: `due` = wysłane, jeszcze niepokazane w czacie
 * (okno MiSKi pokazuje je raz i oznacza jako widziane), `pending` = zaplanowane.
 */
export async function GET() {
  const u = await me()
  if (!u) return NextResponse.json({ due: [], pending: [] }, { headers: NO_STORE })
  const db = createServiceRoleClient()
  const { data, error } = await db
    .from('miska_reminders')
    .select('id, text, remind_at, link, company_id, kind')
    .eq('user_id', u.id)
    .eq('status', 'sent')
    .is('seen_at', null)
    .order('remind_at')
    .limit(20)
  // tabela może jeszcze nie istnieć (przed migracją) – wtedy po prostu nic
  if (error) return NextResponse.json({ due: [], pending: [] }, { headers: NO_STORE })
  if (data?.length)
    await db
      .from('miska_reminders')
      .update({ seen_at: new Date().toISOString() })
      .in(
        'id',
        data.map(r => r.id),
      )
  const pending = await listReminders(db, u.id).catch(() => [])
  return NextResponse.json({ due: data ?? [], pending }, { headers: NO_STORE })
}

/** DELETE /api/si-msk/przypomnienia?id=… – „Cofnij” / odwołanie własnego zaplanowanego przypomnienia. */
export async function DELETE(request: NextRequest) {
  const u = await me()
  if (!u) return apiError(401, 'login')
  try {
    const ok = await cancelReminder(createServiceRoleClient(), u.id, request.nextUrl.searchParams.get('id') ?? '')
    return ok
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: 'Nie ma takiego przypomnienia' }, { status: 404 })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSession, getSessionUser } from '@/lib/session'
import {
  helpBubbleDue,
  helpBubbleLoginKey,
  helpBubbleVariant,
  parseHelpBubbleAction,
  type HelpBubbleRow,
} from '@/lib/si-msk/help-bubble'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

/** Zalogowana osoba i klucz logowania. null = nie pokazujemy (brak sesji albo „Widok jako”). */
async function who(): Promise<{ userId: string; loginKey: string } | null> {
  const [session, user] = await Promise.all([getSession(), getSessionUser()])
  if (!session || !user || user.previewBy) return null
  return { userId: user.id, loginKey: helpBubbleLoginKey(session) }
}

async function load(userId: string): Promise<HelpBubbleRow | null> {
  const { data, error } = await createServiceRoleClient()
    .from('miska_help_bubble')
    .select('shown_count, last_shown_at, last_login_key, answered_at')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as HelpBubbleRow | null) ?? null
}

/** GET /api/si-msk/dymek – czy przy tym logowaniu pokazać dymek przy ikonie MiSKi. */
export async function GET() {
  const w = await who()
  if (!w) return NextResponse.json({ show: false }, { headers: NO_STORE })
  try {
    const row = await load(w.userId)
    return NextResponse.json(
      { show: helpBubbleDue(row, w.loginKey), variant: helpBubbleVariant(row) },
      { headers: NO_STORE },
    )
  } catch {
    // brak tabeli (migracja jeszcze nie weszła) albo błąd bazy: po prostu bez dymka
    return NextResponse.json({ show: false }, { headers: NO_STORE })
  }
}

/** POST /api/si-msk/dymek { action: 'shown' | 'chat' | 'dismiss' } */
export async function POST(request: NextRequest) {
  const w = await who()
  if (!w) return NextResponse.json({ ok: false }, { status: 401, headers: NO_STORE })
  const body = await request.json().catch(() => ({}))
  const action = parseHelpBubbleAction((body as { action?: unknown }).action)
  if (!action) return apiError(400, 'unknown_action')
  const db = createServiceRoleClient()
  const now = new Date().toISOString()
  try {
    const row = await load(w.userId)
    const patch =
      action === 'shown'
        ? { shown_count: (row?.shown_count ?? 0) + 1, last_shown_at: now, last_login_key: w.loginKey }
        : {
            answered_at: now,
            last_answer: action,
            last_shown_at: row?.last_shown_at ?? now,
            last_login_key: w.loginKey,
          }
    const { error } = await db
      .from('miska_help_bubble')
      .upsert({ user_id: w.userId, ...patch, updated_at: now }, { onConflict: 'user_id' })
    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true }, { headers: NO_STORE })
  } catch {
    return NextResponse.json({ ok: false }, { headers: NO_STORE })
  }
}

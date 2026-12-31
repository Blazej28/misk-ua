import { NextResponse } from 'next/server'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isQuietMode, setQuietMode } from '@/lib/push/quiet'
import { getBriefPrefs } from '@/lib/si-msk/brief'

export const dynamic = 'force-dynamic'

/** GET /api/push/quiet – tryb spokojny zalogowanej osoby i stan porannego briefu (codzienne podsumowanie). */
export async function GET() {
  const g = await requireUser()
  if (g.error) return g.error
  const db = createServiceRoleClient()
  const [quiet, brief] = await Promise.all([
    isQuietMode(db, g.user.id),
    getBriefPrefs(db, g.user.id).catch(() => ({ enabled: false, hour: 8 })),
  ])
  return NextResponse.json({ quiet, brief: { enabled: brief.enabled, hour: brief.hour } })
}

/** PUT /api/push/quiet { quiet: boolean } – włącza/wyłącza tryb spokojny (tylko własne ustawienie). */
export async function PUT(req: Request) {
  const g = await requireUser()
  if (g.error) return g.error
  const body = (await req.json().catch(() => null)) as { quiet?: unknown } | null
  if (typeof body?.quiet !== 'boolean') return jsonError(400, 'Brak ustawienia trybu spokojnego')
  try {
    await setQuietMode(createServiceRoleClient(), g.user.id, body.quiet)
  } catch {
    return jsonError(500, 'Nie udało się zapisać ustawienia')
  }
  return NextResponse.json({ quiet: body.quiet })
}

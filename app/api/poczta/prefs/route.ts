import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { mailErrorResponse, noStore, requireMailUser } from '@/lib/mail/api'
import { normalizeMailPrefs } from '@/lib/mail/prefs'

export const dynamic = 'force-dynamic'

/** GET /api/poczta/prefs — układ Poczty zapisany na koncie osoby (null = domyślny). */
export async function GET() {
  const g = await requireMailUser()
  if (g.error) return g.error
  const { data, error } = await createServiceRoleClient()
    .from('mail_user_prefs')
    .select('prefs')
    .eq('user_id', g.user.id)
    .maybeSingle()
  if (error && !isMissingTable(error)) return mailErrorResponse(error)
  return NextResponse.json({ prefs: data?.prefs ? normalizeMailPrefs(data.prefs) : null }, noStore)
}

/** PUT /api/poczta/prefs — { prefs } – zapis układu (panele, podgląd, gęstość, ulubione i ukryte foldery). */
export async function PUT(request: NextRequest) {
  const g = await requireMailUser()
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as { prefs?: unknown }
  const prefs = normalizeMailPrefs(b.prefs)
  if (JSON.stringify(prefs).length > 64_000) return NextResponse.json({ ok: false }, { status: 413 })
  const { error } = await createServiceRoleClient()
    .from('mail_user_prefs')
    .upsert({ user_id: g.user.id, prefs, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
  // Bez tabeli (migracja jeszcze nie weszła) układ zostaje w przeglądarce
  if (error && !isMissingTable(error)) return mailErrorResponse(error)
  return NextResponse.json({ ok: true, prefs }, noStore)
}

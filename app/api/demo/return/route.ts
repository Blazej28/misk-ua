import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { DEMO_RETURN_COOKIE, SESSION_COOKIE, sessionNotRevoked, verifySession } from '@/lib/auth/session-token'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

/** Prawdziwa sesja czekająca w trakcie demo (tylko gdy teraz trwa sesja demo). */
async function pending() {
  const store = await cookies()
  const now = verifySession(store.get(SESSION_COOKIE)?.value)
  const token = store.get(DEMO_RETURN_COOKIE)?.value
  const back = verifySession(token)
  if (!now?.demo || !back || back.demo || !token) return null
  // Sesja czekająca na powrót też przestaje działać po zmianie hasła / „Wyloguj inne urządzenia”
  const { data } = await createServiceRoleClient().from('users').select('*').eq('id', back.uid).maybeSingle()
  if (!data || !sessionNotRevoked(back, (data as { sessions_valid_after?: string | null }).sessions_valid_after)) return null
  return { token, back }
}

/** GET /api/demo/return — czy w demo można wrócić do swojego konta i do kogo. */
export async function GET() {
  const p = await pending()
  if (!p) return NextResponse.json({ available: false }, { headers: NO_STORE })
  const { data } = await createServiceRoleClient().from('users').select('name, email').eq('id', p.back.uid).maybeSingle()
  const u = data as { name?: string; email?: string } | null
  return NextResponse.json({ available: !!u, name: u?.name || u?.email || '' }, { headers: NO_STORE })
}

/** POST /api/demo/return — kończy demo i przywraca sesję prawdziwego konta. */
export async function POST() {
  const p = await pending()
  if (!p) return NextResponse.json({ success: false, error: 'Немає облікового запису для повернення. Увійдіть.' }, { status: 400, headers: NO_STORE })
  const maxAge = Math.max(60, Math.floor((p.back.exp - Date.now()) / 1000))
  const res = NextResponse.json({ success: true, userId: p.back.uid }, { headers: NO_STORE })
  res.cookies.set(SESSION_COOKIE, p.token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge })
  res.cookies.set(DEMO_RETURN_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  return res
}

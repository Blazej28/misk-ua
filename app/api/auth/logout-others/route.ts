import { NextResponse } from 'next/server'
import { getRealSessionUser, getSession } from '@/lib/session'
import { revokeOtherSessions, setRenewedSessionCookie } from '@/lib/auth/revoke-sessions'
import { AUTH_T } from '@/lib/auth/auth-texts'

export const dynamic = 'force-dynamic'

/**
 * POST /api/auth/logout-others – „Wyloguj inne urządzenia”: kończy wszystkie sesje tej osoby
 * poza bieżącym urządzeniem (np. zgubiony telefon, logowanie na cudzym komputerze).
 * W „Widoku jako” dotyczy samego superadmina, nie oglądanej osoby.
 */
export async function POST() {
  const [session, user] = await Promise.all([getSession(), getRealSessionUser()])
  if (!session || !user || user.id !== session.uid)
    return NextResponse.json({ success: false, error: AUTH_T.relogin }, { status: 401 })
  const r = await revokeOtherSessions(user.id, session)
  if (!r.ok) return NextResponse.json({ success: false, error: AUTH_T.logoutOthersFailed }, { status: 500 })
  const res = NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } })
  setRenewedSessionCookie(res, r.token, r.exp)
  return res
}

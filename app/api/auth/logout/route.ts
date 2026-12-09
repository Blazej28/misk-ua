import { NextResponse } from 'next/server'
import { SESSION_COOKIE, getSession } from '@/lib/session'
import { PREVIEW_COOKIE } from '@/lib/auth/preview-as'
import { recordLogout } from '@/lib/auth/login-history'
import { DEMO_RETURN_COOKIE, verifySession } from '@/lib/auth/session-token'
import { cookies } from 'next/headers'

export async function POST() {
  // Historia logowań: zapisujemy godzinę wylogowania (koniec sesji)
  const session = await getSession().catch(() => null)
  if (session?.sid) await recordLogout(session.sid, session.uid)
  // Wylogowanie w demo wylogowuje też prawdziwe konto, które czekało na powrót
  const back = verifySession((await cookies()).get(DEMO_RETURN_COOKIE)?.value)
  if (back?.sid) await recordLogout(back.sid, back.uid)

  const res = NextResponse.json({ success: true })
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  // Wylogowanie kończy też podgląd superadmina „jako użytkownik”
  res.cookies.set(PREVIEW_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  res.cookies.set(DEMO_RETURN_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 })
  return res
}

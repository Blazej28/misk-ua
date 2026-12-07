import { NextResponse } from 'next/server'
import { getRealSessionUser, getSession } from '@/lib/session'
import { touchLogin } from '@/lib/auth/login-history'

export const dynamic = 'force-dynamic'

/**
 * POST /api/auth/heartbeat – aplikacja jest otwarta i widoczna: odświeża czas sesji w historii logowań.
 * Tylko zalogowany, istniejący użytkownik i tylko jego własny wpis (sid z podpisanego tokenu).
 */
export async function POST() {
  const session = await getSession()
  const user = session ? await getRealSessionUser() : null
  if (!session || !user || user.id !== session.uid) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.sid) await touchLogin(session.sid, user.id)
  return NextResponse.json({ ok: true })
}

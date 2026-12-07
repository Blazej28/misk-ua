import { NextResponse } from 'next/server'
import { getSession } from '@/lib/session'
import { touchLogin } from '@/lib/auth/login-history'

export const dynamic = 'force-dynamic'

/** POST /api/auth/heartbeat – aplikacja jest otwarta i widoczna: odświeża czas sesji w historii logowań. */
export async function POST() {
  const session = await getSession()
  if (!session) return NextResponse.json({ ok: false }, { status: 401 })
  if (session.sid) await touchLogin(session.sid, session.uid)
  return NextResponse.json({ ok: true })
}

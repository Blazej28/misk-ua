import { NextResponse } from 'next/server'
import { getSession, getSessionUser } from '@/lib/session'

export const dynamic = 'force-dynamic'

/** GET /api/auth/session — zwraca zalogowanego użytkownika albo 401. */
export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ user: null }, { status: 401 })
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ user: null }, { status: 401 })
  return NextResponse.json({ user, expiresAt: session.exp })
}

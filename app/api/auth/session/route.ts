import { NextResponse } from 'next/server'
import { getSession, getSessionUser } from '@/lib/session'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

/** GET /api/auth/session — zwraca zalogowanego użytkownika albo 401. */
export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ user: null }, { status: 401 })
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ user: null }, { status: 401 })
  const { data: access } = await createServiceRoleClient()
    .from('company_users')
    .select('id, companies!inner(deleted_at)')
    .eq('user_id', user.id)
    .is('companies.deleted_at', null)
    .limit(1)
  return NextResponse.json({ user: { ...user, has_companies: !!access && access.length > 0 }, expiresAt: session.exp })
}

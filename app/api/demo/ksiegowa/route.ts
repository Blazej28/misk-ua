import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  DEMO_OWNER_COOKIE,
  SESSION_COOKIE,
  sessionNotRevoked,
  signSession,
  verifySession,
} from '@/lib/auth/session-token'
import { ensureDemoAccountant } from '@/lib/demo/accountant-view'
import { requireUser } from '@/lib/auth/company-access'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }
const err = (status: number, error: string) =>
  NextResponse.json({ success: false, error }, { status, headers: NO_STORE })
const cookieOpts = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge,
})

/** Sesja właściciela czekająca, gdy teraz trwa podgląd panelu księgowej w demo. */
async function pendingOwner() {
  const store = await cookies()
  const now = verifySession(store.get(SESSION_COOKIE)?.value)
  const token = store.get(DEMO_OWNER_COOKIE)?.value
  const back = verifySession(token)
  if (!now?.demo || !back?.demo || !token || back.uid === now.uid) return null
  const { data } = await createServiceRoleClient().from('users').select('*').eq('id', back.uid).maybeSingle()
  const u = data as {
    is_demo?: boolean
    sessions_valid_after?: string | null
  } | null
  if (!u?.is_demo || !sessionNotRevoked(back, u.sessions_valid_after)) return null
  return { token, back }
}

/** GET /api/demo/ksiegowa — czy trwa podgląd panelu księgowej (wtedy pasek demo pokazuje „Wróć do widoku firmy”). */
export async function GET() {
  const p = await pendingOwner()
  return NextResponse.json({ active: !!p }, { headers: NO_STORE })
}

/**
 * POST /api/demo/ksiegowa { company_id } — „Pokaż panel mojej księgowej”: właściciel firmy demo
 * przechodzi na konto swojej księgowej demo (rola „Księgowa” w tej firmie).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : ''
  if (!companyId) return err(400, 'Brak firmy')
  const u = await requireUser()
  if (u.error) return u.error
  const store = await cookies()
  const ownerToken = store.get(SESSION_COOKIE)?.value
  const session = verifySession(ownerToken)
  if (!session || !ownerToken || session.uid !== u.user.id) return err(401, 'Zaloguj się ponownie')
  if (!session.demo) return err(403, 'To działa tylko w demo')
  const supabase = createServiceRoleClient()
  const { data: link } = await supabase
    .from('company_users')
    .select('role, companies!inner(is_demo)')
    .eq('company_id', companyId)
    .eq('user_id', session.uid)
    .eq('companies.is_demo', true)
    .maybeSingle()
  if ((link as { role?: string } | null)?.role !== 'company_owner') return err(403, 'To nie jest Twoja firma demo')

  let accId: string
  try {
    accId = await ensureDemoAccountant(session.uid, companyId)
  } catch (e) {
    console.error('[demo/ksiegowa]', (e as Error).message)
    return err(500, 'Nie udało się otworzyć panelu księgowej. Spróbuj ponownie.')
  }
  const maxAge = Math.max(60, Math.floor((session.exp - Date.now()) / 1000))
  const res = NextResponse.json({ success: true, userId: accId, companyId }, { headers: NO_STORE })
  res.cookies.set(
    SESSION_COOKIE,
    signSession({
      uid: accId,
      role: 'company_owner',
      exp: session.exp,
      demo: true,
    }),
    cookieOpts(maxAge),
  )
  res.cookies.set(DEMO_OWNER_COOKIE, ownerToken, cookieOpts(maxAge))
  return res
}

/** DELETE /api/demo/ksiegowa — „Wróć do widoku firmy”: przywraca sesję właściciela firmy demo. */
export async function DELETE() {
  const p = await pendingOwner()
  if (!p) return err(400, 'Brak widoku firmy do powrotu. Zaloguj się ponownie.')
  const maxAge = Math.max(60, Math.floor((p.back.exp - Date.now()) / 1000))
  const res = NextResponse.json({ success: true, userId: p.back.uid }, { headers: NO_STORE })
  res.cookies.set(SESSION_COOKIE, p.token, cookieOpts(maxAge))
  res.cookies.set(DEMO_OWNER_COOKIE, '', {
    httpOnly: true,
    path: '/',
    maxAge: 0,
  })
  return res
}

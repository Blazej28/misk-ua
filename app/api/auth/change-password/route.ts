import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRealSessionUser, getSession } from '@/lib/session'
import { isBreachedPassword, isWeakPassword } from '@/lib/auth/weak-password'
import { AUTH_T } from '@/lib/auth/auth-texts'
import { revokeOtherSessions, setRenewedSessionCookie } from '@/lib/auth/revoke-sessions'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'

export const dynamic = 'force-dynamic'

// Ograniczenie prób zgadywania obecnego hasła: licznik w bazie wspólny dla wszystkich instancji
// oraz dodatkowo w pamięci instancji (działa też, gdy baza licznika nie odpowiada)
const attempts = new Map<string, { count: number; until: number }>()
const MAX_ATTEMPTS = 8
const WINDOW_MS = 10 * 60 * 1000

/**
 * POST /api/auth/change-password
 * Body: { currentPassword, newPassword }
 * Zalogowana osoba zmienia własne hasło (np. tymczasowe nadane przez administratora).
 */
export async function POST(request: NextRequest) {
  // W „Widoku jako” superadmin zmienia swoje hasło, nie hasło oglądanej osoby
  const sessionUser = await getRealSessionUser()
  if (!sessionUser) return apiError(401, 'login')

  let body: { currentPassword?: unknown; newPassword?: unknown }
  try {
    body = await request.json()
  } catch {
    return apiError(400, 'invalid_request')
  }
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : ''
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : ''

  if (!currentPassword || !newPassword) {
    return NextResponse.json({ error: 'Podaj obecne i nowe hasło' }, { status: 400 })
  }
  if (newPassword.length < 8) {
    return NextResponse.json({ error: 'Nowe hasło musi mieć co najmniej 8 znaków' }, { status: 400 })
  }
  if (newPassword.length > 72) {
    // bcrypt bierze pod uwagę tylko 72 bajty
    return NextResponse.json({ error: 'Nowe hasło może mieć najwyżej 72 znaki' }, { status: 400 })
  }
  if (isWeakPassword(newPassword)) {
    return NextResponse.json({ error: AUTH_T.weakNew }, { status: 400 })
  }
  if (await isBreachedPassword(newPassword)) {
    return NextResponse.json({ error: AUTH_T.breachedNew }, { status: 400 })
  }
  if (newPassword === currentPassword) {
    return NextResponse.json({ error: 'Nowe hasło musi się różnić od obecnego' }, { status: 400 })
  }

  const key = sessionUser.id
  const a = attempts.get(key)
  if (
    (a && a.until > Date.now() && a.count >= MAX_ATTEMPTS) ||
    (await keyRateLimited('change-password', key, MAX_ATTEMPTS, WINDOW_MS))
  ) {
    return NextResponse.json({ error: 'Zbyt wiele prób. Spróbuj ponownie za kilka minut.' }, { status: 429 })
  }

  const supabase = createServiceRoleClient()
  const { data: user, error } = await supabase
    .from('users')
    .select('id, password_hash')
    .eq('id', sessionUser.id)
    .maybeSingle()
  if (error) {
    console.error('[auth/change-password] users query failed:', error.message)
    return NextResponse.json({ error: 'Błąd serwera. Spróbuj za chwilę.' }, { status: 500 })
  }
  if (!user) return apiError(401, 'login')

  const ok = !!user.password_hash && (await bcrypt.compare(currentPassword, user.password_hash))
  if (!ok) {
    const now = Date.now()
    if (!a || a.until < now) attempts.set(key, { count: 1, until: now + WINDOW_MS })
    else a.count++
    return NextResponse.json({ error: 'Obecne hasło jest nieprawidłowe' }, { status: 400 })
  }
  attempts.delete(key)

  const passwordHash = await bcrypt.hash(newPassword, 12)
  const { error: updError } = await supabase
    .from('users')
    .update({ password_hash: passwordHash, updated_at: new Date().toISOString() })
    .eq('id', user.id)
  if (updError) {
    console.error('[auth/change-password] update failed:', updError.message)
    return NextResponse.json({ error: 'Nie udało się zmienić hasła' }, { status: 500 })
  }
  // Nowe hasło wylogowuje wszystkie inne urządzenia (np. gdy ktoś znał stare hasło); to urządzenie zostaje zalogowane
  const r = await revokeOtherSessions(user.id, await getSession())
  const res = NextResponse.json({ success: true, otherSessionsEnded: r.ok })
  setRenewedSessionCookie(res, r.token, r.exp)
  return res
}

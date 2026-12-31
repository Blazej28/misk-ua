import { clearLoginFailures } from '@/lib/auth/login-throttle'
import { clearCodeGuesses } from '@/lib/auth/two-factor'
import { NextRequest, NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { AUTH_T } from '@/lib/auth/auth-texts'
import { LANG_COOKIE, cleanUiLanguage } from '@/lib/i18n/core'
import { emailCodesAvailable, requestEmailCode, verifyEmailCode } from '@/lib/auth/email-code'
import { loginClientIp } from '@/lib/auth/login-throttle'
import { revokeOtherSessions } from '@/lib/auth/revoke-sessions'
import { isBreachedPassword, isWeakPassword } from '@/lib/auth/weak-password'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/

/** Prawdziwe (nie demo) konto o tym adresie. */
async function realUser(email: string): Promise<{ id: string } | null> {
  const pattern = email.replace(/[\\%_*]/g, m => '\\' + m)
  const { data } = await createServiceRoleClient().from('users').select('id, is_demo').ilike('email', pattern).limit(1)
  const u = data?.[0] as { id: string; is_demo?: boolean } | undefined
  return u && u.is_demo !== true ? { id: u.id } : null
}

/**
 * „Nie pamiętasz hasła?” na stronie logowania.
 * POST { email } – wysyła kod na e-mail (odpowiedź zawsze taka sama: nie zdradzamy, czy konto istnieje).
 * POST { email, code, newPassword } – ustawia nowe hasło i kończy wszystkie dotychczasowe sesje konta.
 */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as { email?: unknown; code?: unknown; newPassword?: unknown }
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : ''
  if (!EMAIL_RE.test(email))
    return NextResponse.json({ error: AUTH_T.emailInvalid }, { status: 400, headers: NO_STORE })
  if (!emailCodesAvailable())
    return NextResponse.json({ error: AUTH_T.codeSendFailed }, { status: 503, headers: NO_STORE })

  if (typeof b.code !== 'string' || !b.code) {
    const user = await realUser(email)
    const r = await requestEmailCode('reset', email, loginClientIp(request.headers), !!user, {
      background: true,
      lang: cleanUiLanguage(request.cookies.get(LANG_COOKIE)?.value),
    })
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: NO_STORE })
    return NextResponse.json({ success: true, message: AUTH_T.codeSent }, { headers: NO_STORE })
  }

  const newPassword = typeof b.newPassword === 'string' ? b.newPassword : ''
  if (newPassword.length < 8)
    return NextResponse.json({ error: AUTH_T.passwordShort }, { status: 400, headers: NO_STORE })
  if (newPassword.length > 72)
    return NextResponse.json({ error: AUTH_T.passwordLong }, { status: 400, headers: NO_STORE })
  if (isWeakPassword(newPassword))
    return NextResponse.json({ error: AUTH_T.weakNew }, { status: 400, headers: NO_STORE })
  if (await isBreachedPassword(newPassword))
    return NextResponse.json({ error: AUTH_T.breachedNew }, { status: 400, headers: NO_STORE })

  // Limit sprawdzeń kodu z jednego IP (oprócz 5 prób na kod) – przeciw zgadywaniu wielu kodów naraz
  if (await ipRateLimited('email-code-verify', request.headers, 20, 15 * 60 * 1000))
    return NextResponse.json({ error: AUTH_T.codeTooMany }, { status: 429, headers: NO_STORE })
  const v = await verifyEmailCode('reset', email, b.code, true)
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400, headers: NO_STORE })
  const user = await realUser(email)
  if (!user) return NextResponse.json({ error: AUTH_T.codeWrong }, { status: 400, headers: NO_STORE })

  const { error } = await createServiceRoleClient()
    .from('users')
    .update({ password_hash: await bcrypt.hash(newPassword, 12), updated_at: new Date().toISOString() })
    .eq('id', user.id)
  if (error) return NextResponse.json({ error: AUTH_T.saveFailed }, { status: 500, headers: NO_STORE })
  await revokeOtherSessions(user.id, null)
  // Właściciel potwierdził się kodem z e-maila – cudze złe próby nie blokują mu już logowania (audyt P4-01)
  await Promise.all([clearLoginFailures(email), clearCodeGuesses(user.id)])
  return NextResponse.json({ success: true, message: AUTH_T.resetDone }, { headers: NO_STORE })
}

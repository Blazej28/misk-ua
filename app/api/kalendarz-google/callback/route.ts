import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { exchangeGoogleCode, GoogleCalError, googleRedirectUri, GOOGLE_SCOPES } from '@/lib/gcal/google'
import { saveConnection } from '@/lib/gcal/store'
import { GT } from '@/lib/gcal/texts'
import { verifyOAuthState } from '@/lib/mail/secret'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const PAGE = '/integrations/kalendarz-google'

/** GET /api/kalendarz-google/callback?code=&state= — powrót z Google: zapis połączenia (tokeny zaszyfrowane). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const back = (q: string) => NextResponse.redirect(new URL(`${PAGE}?${q}`, request.nextUrl.origin))
  const fail = (msg: string) => back(`error=${encodeURIComponent(msg)}`)
  const state = verifyOAuthState(sp.get('state'))
  const g = await requireUser()
  if (g.error || !state || state.acc !== 'gcal' || state.uid !== g.user.id || g.user.previewBy)
    return fail(GT.errGoogle)
  if (sp.get('error'))
    return fail(sp.get('error') === 'access_denied' ? GT.notConnected : `${GT.errGoogle}: ${sp.get('error')}`)
  const code = sp.get('code')
  if (!code) return fail(GT.errGoogle)
  try {
    const t = await exchangeGoogleCode(code, googleRedirectUri(request.nextUrl.origin))
    // osoba mogła odznaczyć dostęp do kalendarza na ekranie zgody Google
    const calScope = GOOGLE_SCOPES.split(' ').find(s => s.includes('calendar'))!
    if (t.scope && !t.scope.split(' ').includes(calScope)) return fail(GT.notConnected)
    await saveConnection(g.user.id, {
      email: t.email,
      refresh: t.refresh_token,
      access: t.access_token,
      expiresAt: t.expires_at,
    })
    return back('connected=1')
  } catch (e) {
    return fail(e instanceof GoogleCalError ? `${GT.errGoogle}: ${safeErrorText(e.message)}` : GT.errGeneric)
  }
}

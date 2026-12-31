import { NextRequest, NextResponse } from 'next/server'
import { safeErrorText } from '@/lib/security/safe-error'
import { upsertMailAccount } from '@/lib/mail/accounts'
import { requireMailUser } from '@/lib/mail/api'
import { exchangeMicrosoftCode, microsoftProfile, msRedirectUri } from '@/lib/mail/graph'
import { sealMailSecret, verifyOAuthState } from '@/lib/mail/secret'
import { MT } from '@/lib/mail/texts'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET /api/poczta/microsoft/callback?code=&state= — powrót z logowania Microsoft: zapis skrzynki (token zaszyfrowany). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const state = verifyOAuthState(sp.get('state'))
  const back = (q: string) =>
    NextResponse.redirect(new URL(`${state?.priv ? '/prywatne/poczta' : '/poczta'}?${q}`, request.nextUrl.origin))
  const g = await requireMailUser()
  if (g.error) return back(`error=${encodeURIComponent(MT.errMicrosoft)}`)
  if (!state || state.uid !== g.user.id) return back(`error=${encodeURIComponent(MT.errMicrosoft)}`)
  if (sp.get('error')) {
    const desc = sp.get('error_description') ?? ''
    const msg = /AADSTS65001|AADSTS90094|admin/i.test(desc)
      ? MT.errMicrosoftConsent
      : sp.get('error') === 'access_denied'
        ? MT.errMicrosoft
        : `${MT.errMicrosoft}: ${desc.split('\n')[0].slice(0, 200)}`
    return back(`error=${encodeURIComponent(msg)}`)
  }
  const code = sp.get('code')
  if (!code) return back(`error=${encodeURIComponent(MT.errMicrosoft)}`)
  try {
    const t = await exchangeMicrosoftCode(code, msRedirectUri(request.nextUrl.origin))
    const me = await microsoftProfile(t.access_token)
    if (!me.email) throw new Error(MT.errMicrosoft)
    const accountId = await upsertMailAccount(
      g.user.id,
      {
        provider: 'microsoft',
        email: me.email,
        is_private: !!state.priv,
        display_name: me.name || g.user.name || null,
        secret_sealed: sealMailSecret(t.refresh_token),
        access_sealed: sealMailSecret(t.access_token),
        token_expires_at: t.expires_at,
        imap_host: null,
        smtp_host: null,
        username: null,
      },
      state.co ?? null,
    )
    return back(`connected=${encodeURIComponent(accountId)}`)
  } catch (e) {
    return back(`error=${encodeURIComponent(safeErrorText((e as Error).message) || MT.errMicrosoft)}`)
  }
}

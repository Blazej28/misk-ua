import { NextRequest, NextResponse } from 'next/server'
import { isDemoRequest } from '@/lib/demo/guard'
import { requireMailUser } from '@/lib/mail/api'
import { microsoftAuthorizeUrl, microsoftConfigured, msRedirectUri } from '@/lib/mail/graph'
import { signOAuthState } from '@/lib/mail/secret'
import { MT } from '@/lib/mail/texts'

export const dynamic = 'force-dynamic'

/** GET /api/poczta/microsoft/start?email=&private=1 — przejście do logowania Microsoft (Outlook / Microsoft 365). */
export async function GET(request: NextRequest) {
  const g = await requireMailUser()
  if (g.error) return g.error
  const priv = request.nextUrl.searchParams.get('private') === '1'
  const back = (error: string) => NextResponse.redirect(new URL(`${priv ? '/prywatne/poczta' : '/poczta'}?error=${encodeURIComponent(error)}`, request.nextUrl.origin))
  if (await isDemoRequest()) return back(MT.errDemo)
  if (!microsoftConfigured()) return back(MT.setupMicrosoftOff)
  const email = (request.nextUrl.searchParams.get('email') ?? '').trim().slice(0, 200) || null
  const state = signOAuthState({ uid: g.user.id, priv })
  return NextResponse.redirect(microsoftAuthorizeUrl(msRedirectUri(request.nextUrl.origin), state, email))
}

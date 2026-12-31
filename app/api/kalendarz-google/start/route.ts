import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/company-access'
import { isDemoRequest } from '@/lib/demo/guard'
import { googleAuthorizeUrl, googleConfigured, googleRedirectUri } from '@/lib/gcal/google'
import { GT } from '@/lib/gcal/texts'
import { signOAuthState } from '@/lib/mail/secret'

export const dynamic = 'force-dynamic'

const PAGE = '/integrations/kalendarz-google'

/** GET /api/kalendarz-google/start — przejście do logowania Google (zgoda na Kalendarz). */
export async function GET(request: NextRequest) {
  const back = (error: string) =>
    NextResponse.redirect(new URL(`${PAGE}?error=${encodeURIComponent(error)}`, request.nextUrl.origin))
  const g = await requireUser()
  if (g.error) return NextResponse.redirect(new URL('/login', request.nextUrl.origin))
  if (g.user.previewBy) return back(GT.errPreview)
  if (await isDemoRequest()) return back(GT.errDemo)
  if (!googleConfigured()) return back(GT.notConfigured)
  const state = signOAuthState({ uid: g.user.id, acc: 'gcal' })
  return NextResponse.redirect(
    googleAuthorizeUrl(googleRedirectUri(request.nextUrl.origin), state, request.nextUrl.searchParams.get('email')),
  )
}

import { NextResponse, type NextRequest } from 'next/server'
import { SESSION_COOKIE, verifySession } from '@/lib/auth/session-token'
import { isPublicApi } from '@/lib/auth/api-access'
import { demoBlockedApi } from '@/lib/demo/api-block'
import { DEMO_BLOCKED_MESSAGE } from '@/lib/demo/kinds'
import { PREVIEW_COOKIE, PREVIEW_READ_ONLY_MESSAGE, parsePreview, previewBlocksRequest } from '@/lib/auth/preview-as'

/**
 * Pierwsza linia obrony API: każde żądanie do /api/* (poza listą w lib/auth/api-access.ts)
 * musi mieć ważne, podpisane ciasteczko sesji. Same trasy nadal sprawdzają,
 * czy użytkownik ma dostęp do konkretnej firmy.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  // Strona główna: gość bez sesji widzi publiczną stronę (/welcome) pod adresem głównym,
  // zamiast przekierowania na logowanie. Zalogowany idzie do aplikacji jak dotąd.
  if (!pathname.startsWith('/api')) {
    if (pathname === '/' && process.env.NEXT_PUBLIC_DEMO_MODE !== 'true') {
      const session = verifySession(request.cookies.get(SESSION_COOKIE)?.value)
      if (!session) return NextResponse.rewrite(new URL('/welcome', request.url))
    }
    return NextResponse.next()
  }
  if (request.method === 'OPTIONS' || isPublicApi(request.method, pathname)) {
    return NextResponse.next()
  }
  const session = verifySession(request.cookies.get(SESSION_COOKIE)?.value)
  if (!session) {
    return NextResponse.json(
      { success: false, error: 'Zaloguj się ponownie' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    )
  }
  // Konto demo: żadnych połączeń z KSeF, integracjami ani zakładania prawdziwych firm (lib/demo/api-block.ts)
  if (session.demo && demoBlockedApi(request.method, pathname)) {
    return NextResponse.json(
      { success: false, demo: true, error: DEMO_BLOCKED_MESSAGE },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    )
  }
  // Superadmin w trybie „Podgląd jako użytkownik”: tylko odczyt (lib/auth/preview-as.ts)
  if (parsePreview(request.cookies.get(PREVIEW_COOKIE)?.value) && previewBlocksRequest(request.method, pathname)) {
    return NextResponse.json(
      { success: false, preview: true, error: PREVIEW_READ_ONLY_MESSAGE },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    )
  }
  return NextResponse.next()
}

export const config = {
  matcher: ['/', '/api/:path*'],
}

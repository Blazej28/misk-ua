import { NextResponse, type NextRequest } from 'next/server'
import { SESSION_COOKIE, verifySession } from '@/lib/auth/session-token'
import { isPublicApi } from '@/lib/auth/api-access'

/**
 * Pierwsza linia obrony API: każde żądanie do /api/* (poza listą w lib/auth/api-access.ts)
 * musi mieć ważne, podpisane ciasteczko sesji. Same trasy nadal sprawdzają,
 * czy użytkownik ma dostęp do konkretnej firmy.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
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
  return NextResponse.next()
}

export const config = {
  matcher: ['/api/:path*'],
}

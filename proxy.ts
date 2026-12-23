import { NextResponse, type NextRequest } from 'next/server'
import { SESSION_COOKIE, verifySession } from '@/lib/auth/session-token'
import { isPublicApi } from '@/lib/auth/api-access'
import { crossSiteBlocked } from '@/lib/security/same-origin'
import { demoBlockedApi } from '@/lib/demo/api-block'
import { METHOD_HEADER } from '@/lib/auth/write-request'
import { DEMO_BLOCKED_MESSAGE } from '@/lib/demo/kinds'
import { isPlOnlyApi, isPlOnlyPath, PL_ONLY_MESSAGE } from '@/lib/country/ua/pl-only'

/**
 * Pierwsza linia obrony API: każde żądanie do /api/* (poza listą w lib/auth/api-access.ts)
 * musi mieć ważne, podpisane ciasteczko sesji. Same trasy nadal sprawdzają,
 * czy użytkownik ma dostęp do konkretnej firmy.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  // MiSK Україна: strony i API modułów tylko dla Polski są wyłączone, także przy wpisaniu adresu
  if (isPlOnlyApi(pathname))
    return NextResponse.json({ success: false, error: PL_ONLY_MESSAGE }, { status: 404, headers: { 'Cache-Control': 'no-store' } })
  if (!pathname.startsWith('/api') && isPlOnlyPath(pathname)) return NextResponse.redirect(new URL('/', request.url))
  // Strona główna: gość bez sesji widzi publiczną stronę (/welcome) pod adresem głównym,
  // zamiast przekierowania na logowanie. Zalogowany idzie do aplikacji jak dotąd.
  if (!pathname.startsWith('/api')) {
    if (pathname === '/' && process.env.NEXT_PUBLIC_DEMO_MODE !== 'true') {
      const session = verifySession(request.cookies.get(SESSION_COOKIE)?.value)
      if (!session) return NextResponse.rewrite(new URL('/welcome', request.url))
    }
    return NextResponse.next()
  }
  // CSRF: żądanie zmieniające dane wysłane z innej witryny – odrzucone (lib/security/same-origin.ts)
  if (crossSiteBlocked(request.method, pathname, request.headers)) {
    return NextResponse.json(
      { success: false, error: 'Запит з іншого сайту заблоковано' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    )
  }
  if (request.method === 'OPTIONS' || isPublicApi(request.method, pathname)) {
    return nextWithMethod(request)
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
  return nextWithMethod(request)
}

/** Przepuszcza żądanie z nagłówkiem metody dla strażników (rola „Tylko podgląd” nie zapisuje – lib/auth/write-request.ts). */
function nextWithMethod(request: NextRequest) {
  const headers = new Headers(request.headers)
  headers.set(METHOD_HEADER, request.method)
  return NextResponse.next({ request: { headers } })
}

export const config = {
  // Next czyta listę statycznie, więc strony tylko-PL są tu wypisane (test tests/country-ua.test.ts pilnuje zgodności z pl-only.ts)
  matcher: [
    '/',
    '/api/:path*',
    '/ksef',
    '/integrations/ksef/:path*',
    '/ksef-auth/:path*',
    '/companies/zus/:path*',
    '/invoices/vat/informacje/:path*',
    '/pit-roczne/:path*',
    '/hr/deklaracje/:path*',
    '/hr/ppk-autozapis/:path*',
    '/hr/legalizacja/:path*',
    '/hr/payroll/:path*',
    '/hr/stanowiska/:path*',
    '/hr/urlopy/:path*',
    '/prywatne/:path*',
    '/invoices/offers/przetargi/:path*',
    '/checklists/:path*',
  ],
}

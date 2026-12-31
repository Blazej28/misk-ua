import { METHOD_HEADER } from '@/lib/auth/write-request'
import { isPlOnlyApi, isPlOnlyPath, PL_ONLY_MESSAGE } from '@/lib/country/ua/pl-only'
import { NextResponse, type NextRequest } from 'next/server'
import { SESSION_COOKIE, verifySession } from '@/lib/auth/session-token'
import { isPublicApi } from '@/lib/auth/api-access'
import { crossSiteBlocked } from '@/lib/security/same-origin'
import { demoBlockedApi } from '@/lib/demo/api-block'
import { DEMO_BLOCKED_MESSAGE, DEMO_KSEF_BANK_MESSAGE } from '@/lib/demo/kinds'
import { previewBlocksPrivate } from '@/lib/security/preview-private'
import { PREVIEW_COOKIE } from '@/lib/auth/preview-as'
import {
  SUPERADMIN_LOG_FAILED_TEXT,
  superadminActionRow,
  writeSuperadminAction,
  type SuperadminActionRow,
} from '@/lib/auth/superadmin-action-log'

/**
 * Pierwsza linia obrony API: każde żądanie do /api/* (poza listą w lib/auth/api-access.ts)
 * musi mieć ważne, podpisane ciasteczko sesji. Same trasy nadal sprawdzają,
 * czy użytkownik ma dostęp do konkretnej firmy.
 */
export function proxy(request: NextRequest): NextResponse | Promise<NextResponse> {
  const { pathname } = request.nextUrl
  // MiSK Україна: strony i API modułów tylko dla Polski są wyłączone, także przy wpisaniu adresu
  if (isPlOnlyApi(pathname))
    return NextResponse.json(
      { success: false, error: PL_ONLY_MESSAGE },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    )
  if (!pathname.startsWith('/api') && isPlOnlyPath(pathname)) return NextResponse.redirect(new URL('/', request.url))
  // Strona główna: gość bez sesji widzi publiczną stronę (/welcome) pod adresem głównym,
  // zamiast przekierowania na logowanie. Zalogowany idzie do aplikacji jak dotąd.
  if (!pathname.startsWith('/api')) {
    // Link do programu polecającego udostępniony np. na Facebooku: gość bez sesji dostaje publiczny opis programu
    // (/polecaj) zamiast ekranu logowania; zalogowany widzi swój program w aplikacji
    if (pathname === '/program-polecajacy' && !verifySession(request.cookies.get(SESSION_COOKIE)?.value))
      return NextResponse.redirect(new URL('/polecaj', request.url))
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
      {
        success: false,
        demo: true,
        error: /ksef|bank/i.test(pathname) ? DEMO_KSEF_BANK_MESSAGE : DEMO_BLOCKED_MESSAGE,
      },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    )
  }
  // „Widok jako”: bez danych prywatnych osoby, zgody za nią i push (lib/security/preview-private.ts)
  if (previewBlocksPrivate(request.method, pathname, session, request.cookies.get(PREVIEW_COOKIE)?.value)) {
    return NextResponse.json(
      { success: false, error: 'W „Widoku jako” nie ma dostępu do prywatnych danych tej osoby' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    )
  }
  // Dziennik superadmina: każda zmiana (także w „Widoku jako”) – kto, kiedy, ścieżka, firma (lib/auth/superadmin-action-log.ts)
  const action = superadminActionRow({
    method: request.method,
    pathname,
    session,
    previewCookie: request.cookies.get(PREVIEW_COOKIE)?.value,
    cookie: name => request.cookies.get(name)?.value,
    correlationId: request.headers.get('x-vercel-id')?.split('::').pop() ?? null,
  })
  // Zmiana superadmina przechodzi dopiero po zapisie w dzienniku (fail-closed, audyt B-11); pozostałe żądania bez czekania
  if (action) return logThenNext(action)
  return NextResponse.next()
}

async function logThenNext(action: SuperadminActionRow): Promise<NextResponse> {
  if (await writeSuperadminAction(action)) return NextResponse.next()
  return NextResponse.json(
    { success: false, error: SUPERADMIN_LOG_FAILED_TEXT },
    { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' } },
  )
}
/** Przepuszcza żądanie z nagłówkiem metody dla strażników (rola „Tylko podgląd” nie zapisuje – lib/auth/write-request.ts). */
function nextWithMethod(request: NextRequest) {
  const headers = new Headers(request.headers)
  headers.set(METHOD_HEADER, request.method)
  return NextResponse.next({ request: { headers } })
}

export const config = {
  matcher: [
    '/',
    '/program-polecajacy',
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
    '/companies/ksef/:path*',
    '/ksef/auth/:path*',
    '/nimda/funkcje-ksef/:path*',
    '/companies/forma-opodatkowania/:path*',
    '/jpk-klientow/:path*',
    '/listy-plac-od-kadr/:path*',
    '/client/bhp-i-obowiazki/:path*',
    '/agencja-pracy/:path*',
  ],
}

import { NextRequest, NextResponse } from 'next/server'
import { normalizeCode } from '@/lib/referral-program/core'
import { REF_COOKIE } from '@/lib/referral-program/server'
import { referrerInfo } from '@/lib/referral-program/welcome'

export const dynamic = 'force-dynamic'

/**
 * Link polecający: /p/KOD (z WhatsAppa MiSKi także ?wa=token numeru) zapamiętuje kod w ciasteczku (60 dni) i prowadzi:
 * - link osoby albo firmy (nie biura) → strona główna MiSK (/?pol=KOD): najpierw kim jesteśmy, co robi program i demo,
 *   decyzja o koncie później (19.12.2026: ludzie z Facebooka nie klikali „Załóż konto” na stronie z samym formularzem);
 *   kod z ciasteczka i tak przypisze polecenie przy rejestracji,
 * - link biura/księgowej albo link z WhatsAppa MiSKi (?wa=) → strona powitalna /polecenie/KOD (wybór: klient tego
 *   biura / mam swoją księgową / biuro; token WhatsApp idzie dalej do formularza).
 * Kod sprawdzamy dopiero przy zakładaniu konta (nieznany kod nic nie zmienia).
 */
export function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  return params.then(async ({ code }) => {
    const c = normalizeCode(code)
    // Link z WhatsAppa MiSKi: token numeru (lib/whatsapp/guest-core.ts) idzie dalej do formularza
    const raw = request.nextUrl.searchParams.get('wa')
    const wa = raw && /^[A-Za-z0-9_-]{40,400}$/.test(raw) ? raw : null
    const info = c && !wa ? await referrerInfo(c).catch(() => null) : null
    const toHome = !!c && !wa && !!info && !info.isOffice
    const url = new URL(toHome ? '/' : c ? `/polecenie/${c}` : '/register', request.url)
    if (toHome) url.searchParams.set('pol', c)
    if (wa) url.searchParams.set('wa', wa)
    const res = NextResponse.redirect(url)
    // Wejście z cudzej strony nie podmienia polecającego zapamiętanego wcześniej (podrzucanie kodów w programie
    // poleceń); link otwarty z aplikacji, maila, WhatsAppa albo wpisany ręcznie (sec-fetch-site: none) – tak.
    const crossSite = request.headers.get('sec-fetch-site') === 'cross-site'
    const keepEarlier = crossSite && !!request.cookies.get(REF_COOKIE)?.value
    if (c && !keepEarlier)
      res.cookies.set(REF_COOKIE, c, {
        maxAge: 60 * 24 * 3600,
        path: '/',
        sameSite: 'lax',
        httpOnly: true,
        secure: true,
      })
    return res
  })
}

import { NextRequest, NextResponse } from 'next/server'
import { normalizeCode } from '@/lib/referral-program/core'
import { REF_COOKIE } from '@/lib/referral-program/server'

/**
 * Link polecający: /p/KOD zapamiętuje kod w ciasteczku (60 dni) i prowadzi do rejestracji.
 * Kod sprawdzamy dopiero przy zakładaniu konta (nieznany kod nic nie zmienia).
 */
export function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  return params.then(({ code }) => {
    const c = normalizeCode(code)
    const url = new URL(c ? `/register?pol=${c}` : '/register', request.url)
    const res = NextResponse.redirect(url)
    if (c) res.cookies.set(REF_COOKIE, c, { maxAge: 60 * 24 * 3600, path: '/', sameSite: 'lax', httpOnly: true, secure: true })
    return res
  })
}

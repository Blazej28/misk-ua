import { NextRequest, NextResponse } from 'next/server'
import { getSessionSecret } from '@/lib/auth/session-token'
import { formatPhone, openGuestToken } from '@/lib/whatsapp/guest-core'
import { waLinkUsed } from '@/lib/whatsapp/phone-verify'

export const dynamic = 'force-dynamic'

/**
 * GET /api/auth/wa-register?t=TOKEN – link rejestracji wysłany przez MiSKę na WhatsAppie numerowi spoza MiSK.
 * Zwraca numer, do którego poszedł link (formularz pokazuje go jako numer WhatsApp konta) i kod polecającego.
 * Token jest zaszyfrowany i ważny 14 dni; numer trafia do konta dopiero przy rejestracji (/api/auth/register).
 * Link jest jednorazowy: po rejestracji z niego kolejne otwarcie mówi, że został już wykorzystany (audyt A-07).
 */
export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get('t')
  const t = openGuestToken(raw, getSessionSecret())
  const headers = { 'Cache-Control': 'no-store' }
  if (!t)
    return NextResponse.json(
      { success: false, error: 'Link wygasł. Napisz do MiSKi na WhatsAppie jeszcze raz.' },
      { status: 400, headers },
    )
  if (await waLinkUsed(raw!))
    return NextResponse.json(
      {
        success: false,
        error: 'Ten link został już wykorzystany. Napisz do MiSKi na WhatsAppie, żeby dostać nowy.',
        used: true,
      },
      { status: 410, headers },
    )
  return NextResponse.json(
    { success: true, phone: t.phone, phoneLabel: formatPhone(t.phone), code: t.code },
    { headers },
  )
}

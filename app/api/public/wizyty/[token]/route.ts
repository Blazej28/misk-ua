import { NextRequest, NextResponse } from 'next/server'
import { publicAction, publicView } from '@/lib/bookings/server'
import { T } from '@/lib/bookings/texts'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * Link klienta do wizyty (losowy token propozycji albo wizyty, bez logowania):
 * GET ?date — zaproponowane terminy (tylko nadal wolne), wizyta, wolne godziny dnia;
 * POST {action: book|decline|cancel|move, start?} — wybór, odmowa, odwołanie, zmiana terminu.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const v = await publicView(token, request.nextUrl.searchParams.get('date')).catch(() => null)
  return v ? NextResponse.json(v, { headers: { 'Cache-Control': 'no-store' } }) : NextResponse.json({ error: T.public.notFound }, { status: 404 })
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  // Każda zmiana terminu to SMS/WhatsApp na koszt firmy: limit działań na link (przegląd 15.12, E12)
  if (await ipRateLimited(`booking-public:${token.slice(0, 64)}`, request.headers, 10, 24 * 60 * 60 * 1000))
    return NextResponse.json({ error: 'Za dużo zmian dzisiaj. Zadzwoń do firmy albo spróbuj jutro.' }, { status: 429 })
  const r = await publicAction(token, body).catch(e => ({ error: safeErrorText(e) }))
  return 'error' in r ? NextResponse.json(r, { status: 400 }) : NextResponse.json(r)
}

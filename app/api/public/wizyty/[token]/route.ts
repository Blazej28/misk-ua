import { NextRequest, NextResponse } from 'next/server'
import { publicAction, publicView } from '@/lib/bookings/server'
import { T } from '@/lib/bookings/texts'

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
  const r = await publicAction(token, body).catch(e => ({ error: (e as Error).message }))
  return 'error' in r ? NextResponse.json(r, { status: 400 }) : NextResponse.json(r)
}

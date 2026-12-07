import { NextRequest, NextResponse } from 'next/server'
import { publicBook, publicView } from '@/lib/przechowalnia/booking'
import { T } from '@/lib/przechowalnia/texts'

export const dynamic = 'force-dynamic'

/**
 * Link klienta przechowalni (losowy token klienta, bez logowania): GET – komplety, wizyty i wolne terminy,
 * POST – prośba o termin (najwyżej 3 otwarte prośby na klienta, firma potwierdza w kalendarzu).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const v = await publicView(token, request.nextUrl.searchParams.get('date')).catch(() => null)
  return v ? NextResponse.json(v, { headers: { 'Cache-Control': 'no-store' } }) : NextResponse.json({ error: T.public.notFound }, { status: 404 })
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const r = await publicBook(token, body).catch(e => ({ error: (e as Error).message }))
  return 'error' in r ? NextResponse.json(r, { status: 400 }) : NextResponse.json(r)
}

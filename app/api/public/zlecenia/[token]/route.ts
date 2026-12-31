import { NextRequest, NextResponse } from 'next/server'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'
import { safeErrorText } from '@/lib/security/safe-error'
import { publicDecision, publicOrder } from '@/lib/service-orders/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ token: string }> }
const NO_STORE = { 'Cache-Control': 'no-store' }
const limited = (r: NextRequest) => ipRateLimited('zlecenie-status', r.headers, 120, 10 * 60_000)
const tooMany = () => NextResponse.json({ error: 'Za dużo zapytań. Spróbuj za kilka minut.' }, { status: 429 })

/** GET — status naprawy dla klienta (losowy token z linku). */
export async function GET(request: NextRequest, { params }: Ctx) {
  if (await limited(request)) return tooMany()
  const r = await publicOrder((await params).token)
  return r
    ? NextResponse.json(r, { headers: NO_STORE })
    : NextResponse.json({ error: 'Link nie istnieje albo wygasł.' }, { status: 404, headers: NO_STORE })
}

/** POST { decision: 'accepted' | 'rejected', amount } — zgoda klienta na koszt naprawy. */
export async function POST(request: NextRequest, { params }: Ctx) {
  if (await limited(request)) return tooMany()
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const r = await publicDecision((await params).token, b && typeof b === 'object' ? b : {})
  if ('error' in r) return NextResponse.json({ error: safeErrorText(r.error) }, { status: 409, headers: NO_STORE })
  return NextResponse.json(r, { headers: NO_STORE })
}

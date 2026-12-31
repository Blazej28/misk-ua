import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { connectOwnMeta } from '@/lib/client-comm/channels'
import { commGuard } from '@/lib/client-comm/guard'
import { metaExchangeCode, metaRegisterNumber } from '@/lib/client-comm/providers'
import { CC_T } from '@/lib/client-comm/texts'

export const dynamic = 'force-dynamic'

/**
 * POST – „Połącz przez Meta” (Embedded Signup). Przeglądarka oddaje jednorazowy kod i identyfikatory numeru,
 * serwer wymienia kod na token firmy, rejestruje numer w Cloud API (poza trybem współistnienia z aplikacją
 * WhatsApp Business) i zapisuje nadawcę tej firmy.
 */
export async function POST(request: NextRequest) {
  const b = await request.json().catch(() => ({}))
  const g = await commGuard(b.company_id, 'manage')
  if (g.error) return g.error
  const code = typeof b.code === 'string' ? b.code : ''
  const phoneNumberId = String(b.phone_number_id ?? '').replace(/\D/g, '')
  const wabaId = String(b.waba_id ?? '').replace(/\D/g, '')
  if (!code || !phoneNumberId) return NextResponse.json({ error: CC_T.err.metaFields }, { status: 400 })
  const ex = await metaExchangeCode(code)
  if (!ex.ok)
    return NextResponse.json(
      { error: ex.error === 'not_configured' ? CC_T.err.signupOff : `${CC_T.err.metaCheck} ${ex.error}` },
      { status: 400 },
    )
  if (!b.coexistence) await metaRegisterNumber(phoneNumberId, ex.token, String(crypto.randomInt(100000, 999999)))
  const r = await connectOwnMeta(g.companyId, { phoneNumberId, wabaId, token: ex.token, userId: g.user.id })
  return 'error' in r
    ? NextResponse.json({ error: r.error }, { status: 400 })
    : NextResponse.json({ ok: true, number: r.number })
}

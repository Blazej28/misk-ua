import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires } from '@/lib/przechowalnia/api'
import { overview } from '@/lib/przechowalnia/server'
import { outboxLink, smsConfigured } from '@/lib/przechowalnia/notify'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/przechowalnia/overview?company_id=… — panel: komplety, klienci, pojazdy, miejsca, opłaty, wizyty, wiadomości do wysłania. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompanyTires(companyId)
  if (g.error) return g.error
  try {
    const o = await overview(companyId!)
    return NextResponse.json({
      ...o,
      outbox: o.outbox.map(m => ({ ...m, open_url: outboxLink(m) })),
      sms_configured: smsConfigured(),
    })
  } catch (e) {
    return errorJson((e as Error).message, 500)
  }
}

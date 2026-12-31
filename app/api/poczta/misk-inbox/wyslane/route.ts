import { NextRequest, NextResponse } from 'next/server'
import { requireMiskInbox } from '@/lib/mail/misk-inbox'
import { listMiskSent } from '@/lib/mail/misk-sent'

export const dynamic = 'force-dynamic'

/**
 * GET /api/poczta/misk-inbox/wyslane?companyId=…&limit=… – zakładka „Wysłane” w skrzynce adresu MiSK:
 * odpowiedzi na maile i nowe wiadomości z kontakt@ (firma MiSK). Te same osoby co lista maili („Kto ma dostęp”).
 */
export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams
  const companyId = sp.get('companyId')
  const g = await requireMiskInbox(companyId)
  if (g.error) return g.error
  const sent = await listMiskSent(companyId!, Number(sp.get('limit')) || 50)
  return NextResponse.json({ sent }, { headers: { 'Cache-Control': 'no-store' } })
}

import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { inboundMessage } from '@/lib/email/inbound'

export const dynamic = 'force-dynamic'

/** GET /api/documents/email-inbox/message?companyId=…&logId=… – „Podgląd” maila: treść, załączniki i co z nimi zrobiliśmy. */
export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams
  const companyId = sp.get('companyId')
  const g = await requireCompanyAccess(companyId, { view: 'documents' })
  if (g.error) return g.error
  const msg = await inboundMessage(companyId!, String(sp.get('logId') ?? ''))
  if (!msg) return NextResponse.json({ error: 'Nie znaleziono maila.' }, { status: 404 })
  return NextResponse.json({ message: msg }, { headers: { 'Cache-Control': 'no-store' } })
}

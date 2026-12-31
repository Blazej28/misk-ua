import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { requireMiskInbox } from '@/lib/mail/misk-inbox'
import { inboundMessage, summarizeEmailDocument } from '@/lib/email/inbound'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** GET /api/documents/email-inbox/message?companyId=…&logId=… – „Podgląd” maila: treść, załączniki, zapisane pliki i co z nimi zrobiliśmy. */
export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams
  const companyId = sp.get('companyId')
  const g = await requireMiskInbox(companyId)
  if (g.error) return g.error
  // peek=1: mail pokazany sam po wejściu do Poczty – zostaje nieprzeczytany dla firmy
  const msg = await inboundMessage(companyId!, String(sp.get('logId') ?? ''), sp.get('peek') === '1')
  if (!msg) return NextResponse.json({ error: 'Nie znaleziono maila.' }, { status: 404 })
  return NextResponse.json({ message: msg }, { headers: { 'Cache-Control': 'no-store' } })
}

/** POST /api/documents/email-inbox/message { companyId, documentId } – „Odczytaj AI”: opis arkusza Excel/CSV zapisanego z maila. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string; documentId?: string }
  const g = await requireMiskInbox(body.companyId ?? null, { write: true })
  if (g.error) return g.error
  // Zapis opisu dokumentu: prawo do dokumentów, bez „Tylko podgląd” (przegląd 15.12, C-9)
  const w = await requireCompanyAccess(body.companyId ?? null, { permission: 'documents', write: true })
  if (w.error) return w.error
  const r = await summarizeEmailDocument(body.companyId!, String(body.documentId ?? ''))
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json(r)
}

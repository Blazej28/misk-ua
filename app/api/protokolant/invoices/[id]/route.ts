import { NextRequest, NextResponse } from 'next/server'
import { invoicePayload, requireClientInvoice } from '@/lib/invoicing/writer-invoices'

export const dynamic = 'force-dynamic'

/** GET /api/protokolant/invoices/[id] — podgląd faktury wystawionej zleceniodawcy protokolanta. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireClientInvoice(id)
  if ('error' in a) return a.error
  const r = await invoicePayload({ id, from_ksef: a.from_ksef }, a.writer.company_id, request.nextUrl.origin)
  if ('error' in r) return r.error
  return NextResponse.json(r.payload, { headers: { 'Cache-Control': 'no-store' } })
}

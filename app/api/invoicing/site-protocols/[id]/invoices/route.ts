import { NextRequest, NextResponse } from 'next/server'
import { protocolInvoiceCandidates, requireCompanyProtocol } from '@/lib/invoicing/site-protocols-server'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/site-protocols/[id]/invoices — faktury do „Podepnij fakturę” (ten sam zleceniodawca, wolne). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireCompanyProtocol(id, true)
  if ('error' in a) return a.error
  return NextResponse.json(
    { invoices: await protocolInvoiceCandidates(a.protocol) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

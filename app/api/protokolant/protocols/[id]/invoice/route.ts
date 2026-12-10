import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireOwnProtocol } from '@/lib/invoicing/site-protocols-server'
import { publicInvoicePayload } from '@/lib/invoicing/public-invoice'

export const dynamic = 'force-dynamic'

/** GET /api/protokolant/protocols/[id]/invoice — faktura wystawiona do własnego protokołu (podgląd i wydruk). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireOwnProtocol(id)
  if ('error' in a) return a.error
  if (!a.protocol.invoice_id) return NextResponse.json({ error: 'Do tego protokołu nie ma jeszcze faktury' }, { status: 404 })
  const { data: inv } = await createServiceRoleClient().from('sales_invoices').select('*').eq('id', a.protocol.invoice_id).maybeSingle()
  if (!inv || !['issued', 'paid'].includes(inv.status) || inv.company_id !== a.protocol.company_id)
    return NextResponse.json({ error: 'Faktura nie jest jeszcze wystawiona' }, { status: 404 })
  return NextResponse.json(await publicInvoicePayload(inv as Record<string, unknown> & { id: string; company_id: string }, request.nextUrl.origin), { headers: { 'Cache-Control': 'no-store' } })
}

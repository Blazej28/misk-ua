import { NextRequest, NextResponse } from 'next/server'
import { protocolInvoices, requireOwnProtocol } from '@/lib/invoicing/site-protocols-server'
import { invoicePayload } from '@/lib/invoicing/writer-invoices'

export const dynamic = 'force-dynamic'

/**
 * GET /api/protokolant/protocols/[id]/invoice[?f=…] — faktura do protokołu (podgląd i wydruk): z MiSK albo pobrana z KSeF
 * (ten sam szablon), a ?f= – korekta tej faktury (id z listy „corrections” protokołu).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const a = await requireOwnProtocol(id)
  if ('error' in a) return a.error
  const p = a.protocol
  const info = (await protocolInvoices([p])).get(p.id)
  if (!info || !['issued', 'paid'].includes(info.status))
    return NextResponse.json({ error: 'Do tego protokołu nie ma jeszcze faktury' }, { status: 404 })
  // Dozwolone: faktura protokołu, druga podpięta faktura i korekty faktury protokołu
  const allowed = [{ id: info.id, from_ksef: info.from_ksef }, ...info.refs]
  const want = request.nextUrl.searchParams.get('f')
  const ref = want ? allowed.find(r => r.id === want) : allowed[0]
  if (!ref) return NextResponse.json({ error: 'Nie ma takiej faktury przy tym protokole' }, { status: 404 })
  const links = allowed.map(r => ({
    id: r.id,
    number: r.id === info.id ? info.number : (info.refs.find(x => x.id === r.id)?.number ?? null),
    correction: r.id !== info.id && info.refs.find(x => x.id === r.id)?.correction === true,
  }))
  const r = await invoicePayload(ref, p.company_id, request.nextUrl.origin)
  if ('error' in r) return r.error
  return NextResponse.json({ ...r.payload, links, current: ref.id }, { headers: { 'Cache-Control': 'no-store' } })
}

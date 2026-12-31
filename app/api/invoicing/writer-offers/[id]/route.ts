import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { WO_T } from '@/lib/invoicing/writer-offer-texts'

export const dynamic = 'force-dynamic'

/** DELETE /api/invoicing/writer-offers/[id] — anulowanie prośby „Zostań protokolantem firmy”, póki nie została przyjęta (link przestaje działać). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: WO_T.cannotCancel }, { status: 404 })
  const supabase = createServiceRoleClient()
  const { data: offer } = await supabase
    .from('protocol_writer_offers')
    .select('id, from_company_id, status')
    .eq('id', id)
    .maybeSingle()
  if (!offer) return NextResponse.json({ error: WO_T.cannotCancel }, { status: 404 })
  const g = await guardCompany(offer.from_company_id as string, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const { data, error } = await supabase
    .from('protocol_writer_offers')
    .update({ status: 'cancelled', token: null })
    .eq('id', id)
    .eq('status', 'pending')
    .select('id')
  if (error) return dbError(error.message)
  if (!data?.length) return NextResponse.json({ error: WO_T.cannotCancel }, { status: 409 })
  return NextResponse.json({ ok: true })
}

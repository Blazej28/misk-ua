import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireWriter } from '@/lib/invoicing/site-protocols-server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/protokolant/templates?company_id=… — wcześniejsze protokoły protokolanta w tej firmie jako szablony
 * („Nowy protokół” → „Zacznij od”): budowa, umowa, zleceniodawca, przedstawiciele i prace ze stawkami.
 * Tylko jego własne protokoły.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const w = await requireWriter(companyId)
  if ('error' in w) return w.error
  const { data, error } = await createServiceRoleClient()
    .from('site_protocols')
    .select(
      'id, number, protocol_date, project_id, site, contract_number, client_name, client_nip, client_address, client_representative, contractor_representative, items',
    )
    .eq('company_id', companyId!)
    .eq('writer_id', w.writer.id)
    .order('protocol_date', { ascending: false })
    .order('number_seq', { ascending: false })
    .limit(30)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ templates: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}

import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { companyBasics, requireWriter } from '@/lib/invoicing/site-protocols-server'
import { readProtocol, PROTOCOL_FILE_TYPES } from '@/lib/invoicing/protocol-ai'
import { cleanItem, type SiteProtocolItem } from '@/lib/invoicing/site-protocols'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const maxDuration = 120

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
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ templates: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}

/**
 * POST /api/protokolant/templates (multipart: company_id, file) — „Wgraj swój protokół jako szablon”:
 * AI czyta własny protokół protokolanta (PDF / zdjęcie) i zwraca dane do formularza. Nic się nie zapisuje.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  const companyId = form?.get('company_id')
  const w = await requireWriter(typeof companyId === 'string' ? companyId : null)
  if ('error' in w) return w.error
  const file = form?.get('file')
  if (!(file instanceof File) || !file.size)
    return NextResponse.json({ error: 'Wybierz plik protokołu' }, { status: 400 })
  const mime = PROTOCOL_FILE_TYPES.includes(file.type)
    ? file.type
    : file.name.toLowerCase().endsWith('.pdf')
      ? 'application/pdf'
      : file.type
  if (!PROTOCOL_FILE_TYPES.includes(mime))
    return NextResponse.json({ error: 'Wgraj protokół jako PDF albo zdjęcie (JPG, PNG)' }, { status: 400 })
  const company = await companyBasics(companyId as string)
  const r = await readProtocol({
    file: { bytes: new Uint8Array(await file.arrayBuffer()), mime },
    company,
    companyId: companyId as string,
  })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 422 })
  const items = r.items.map(i => cleanItem(i)).filter((i): i is SiteProtocolItem => !!i)
  return NextResponse.json({
    template: {
      id: `file-${Date.now()}`,
      number: r.protocol_number || file.name.slice(0, 80),
      protocol_date: r.protocol_date ?? todayInCountry(),
      project_id: null,
      site: r.site,
      contract_number: r.contract_number,
      client_name: r.buyer_name,
      client_nip: r.buyer_nip,
      client_address: r.buyer_address,
      client_representative: r.client_representative ?? null,
      contractor_representative: r.contractor_representative ?? null,
      items,
    },
  })
}

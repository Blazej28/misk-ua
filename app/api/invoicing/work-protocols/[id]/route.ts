import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { sellerSnapshot } from '@/lib/invoicing/invoice-service'
import { protocolFieldsFromBody } from '@/lib/invoicing/work-protocols'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  const { data } = await createServiceRoleClient().from('work_protocols').select('*').eq('id', id).maybeSingle()
  return data as (Record<string, unknown> & { company_id: string; offer_id: string | null }) | null
}

/** GET /api/invoicing/work-protocols/[id] — protokół z danymi firmy, logo i numerem oferty (do wydruku). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await load(id)
  if (!p) return NextResponse.json({ error: 'Nie znaleziono protokołu' }, { status: 404 })
  const g = await guardCompany(p.company_id, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [seller, logo, offer] = await Promise.all([
    sellerSnapshot(p.company_id),
    supabase.from('invoice_settings').select('logo_data').eq('company_id', p.company_id).maybeSingle(),
    p.offer_id ? supabase.from('sales_offers').select('id, number, invoice_id').eq('id', p.offer_id).maybeSingle() : Promise.resolve({ data: null }),
  ])
  return NextResponse.json({ protocol: p, seller, seller_logo: (logo.data?.logo_data as string | null | undefined) ?? null, offer: offer.data ?? null })
}

/** PATCH /api/invoicing/work-protocols/[id] — zmiana protokołu (prace, zdjęcia, status, uwagi). */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await load(id)
  if (!p) return NextResponse.json({ error: 'Nie znaleziono protokołu' }, { status: 404 })
  const g = await guardCompany(p.company_id, 'invoices', undefined, 'offers')
  if (g.error) return g.error
  const fields = protocolFieldsFromBody((await request.json().catch(() => ({}))) as Record<string, unknown>)
  if ('error' in fields) return NextResponse.json({ error: fields.error }, { status: 400 })
  // Zdjęcia muszą należeć do tej firmy (albo być przykładowymi zdjęciami demo)
  if (Array.isArray(fields.photos)) {
    const prefix = `/api/files/documents/${p.company_id}/`
    fields.photos = (fields.photos as { url: string }[]).filter(ph => ph.url.startsWith(prefix) || ph.url.startsWith('/demo/'))
  }
  const { data, error } = await createServiceRoleClient()
    .from('work_protocols')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single()
  if (error) return dbError(error.message)
  return NextResponse.json({ protocol: data })
}

/** DELETE /api/invoicing/work-protocols/[id] */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await load(id)
  if (!p) return NextResponse.json({ error: 'Nie znaleziono protokołu' }, { status: 404 })
  const g = await guardCompany(p.company_id, 'invoices', undefined, 'offers')
  if (g.error) return g.error
  const { error } = await createServiceRoleClient().from('work_protocols').delete().eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

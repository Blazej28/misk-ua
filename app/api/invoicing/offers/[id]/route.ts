import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { docModule, type DocKind } from '@/lib/invoicing/offers'
import { sellerSnapshot } from '@/lib/invoicing/invoice-service'
import { offerFieldsFromBody } from '@/lib/invoicing/offers'
import { checkOfferProject, offerDbError } from '../shared'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('sales_offers').select('*').eq('id', id).maybeSingle()
  return data as (Record<string, unknown> & { company_id: string }) | null
}

/** GET /api/invoicing/offers/[id] — oferta z danymi sprzedawcy i logo (do wydruku). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const offer = await load(id)
  if (!offer) return NextResponse.json({ error: 'Nie znaleziono oferty' }, { status: 404 })
  const g = await guardCompany(offer.company_id, undefined, 'invoices', docModule(offer.doc_kind as DocKind))
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [seller, logo] = await Promise.all([
    sellerSnapshot(offer.company_id),
    supabase.from('invoice_settings').select('logo_data').eq('company_id', offer.company_id).maybeSingle(),
  ])
  return NextResponse.json({ offer, seller, seller_logo: (logo.data?.logo_data as string | null | undefined) ?? null })
}

/** PATCH /api/invoicing/offers/[id] — zmiana oferty, statusu albo powiązanie z wystawioną fakturą (invoice_id). */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const offer = await load(id)
  if (!offer) return NextResponse.json({ error: 'Nie znaleziono oferty' }, { status: 404 })
  const g = await guardCompany(offer.company_id, 'invoices', undefined, docModule(offer.doc_kind as DocKind))
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const fields = offerFieldsFromBody(body)
  if ('error' in fields) return NextResponse.json({ error: fields.error }, { status: 400 })
  const projectErr = await checkOfferProject(offer.company_id, fields.project_id)
  if (projectErr) return NextResponse.json({ error: projectErr }, { status: 400 })
  const supabase = createServiceRoleClient()
  if (typeof body.invoice_id === 'string' && body.invoice_id) {
    const { data: inv } = await supabase.from('sales_invoices').select('company_id').eq('id', body.invoice_id).maybeSingle()
    if (!inv || inv.company_id !== offer.company_id) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 400 })
    fields.invoice_id = body.invoice_id
    // Видаткова накладна zachowuje swój status, oferta staje się zaakceptowana
    if ((offer as { doc_kind?: string }).doc_kind !== 'delivery') fields.status = 'accepted'
  }
  // Zmiana daty na inny rok nie zmienia numeru (numer nadany przy utworzeniu zostaje)
  const { data, error } = await supabase
    .from('sales_offers')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single()
  if (error) return offerDbError(error.message)
  return NextResponse.json({ offer: data })
}

/** DELETE /api/invoicing/offers/[id] — usuwa ofertę (faktury z niej wystawione zostają). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const offer = await load(id)
  if (!offer) return NextResponse.json({ error: 'Nie znaleziono oferty' }, { status: 404 })
  const g = await guardCompany(offer.company_id, 'invoices', undefined, docModule(offer.doc_kind as DocKind))
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('sales_offers').delete().eq('id', id)
  if (error) return offerDbError(error.message)
  return NextResponse.json({ ok: true })
}

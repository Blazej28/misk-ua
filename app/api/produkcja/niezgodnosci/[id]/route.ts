import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { NC_BUCKET, UUID, belongs, cleanNcInput, cleanPhotos, dbError, ownProject } from '@/lib/produkcja/server'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }

async function load(id: string) {
  if (!UUID.test(id)) return null
  const { data } = await createServiceRoleClient().from('nonconformities').select('*').eq('id', id).maybeSingle()
  return data as (Record<string, unknown> & { company_id: string; photos: { path: string; name: string }[] }) | null
}

/** GET /api/produkcja/niezgodnosci/[id] — niezgodność z podpisanymi linkami do zdjęć (ważne 10 minut). */
export async function GET(_request: NextRequest, { params }: Params) {
  const { id } = await params
  const nc = await load(id)
  if (!nc) return NextResponse.json({ error: 'Nie znaleziono niezgodności' }, { status: 404 })
  const g = await requireCompanyAccess(nc.company_id, { module: 'nonconformities', view: 'invoices' })
  if (g.error) return g.error
  const photos = Array.isArray(nc.photos) ? nc.photos : []
  const urls = photos.length
    ? await createServiceRoleClient()
        .storage.from(NC_BUCKET)
        .createSignedUrls(
          photos.map(p => p.path),
          600,
        )
    : { data: [] }
  return NextResponse.json({
    item: nc,
    photo_urls: (urls.data ?? []).map((u, i) => ({ ...photos[i], url: u.signedUrl })),
  })
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params
  const nc = await load(id)
  if (!nc) return NextResponse.json({ error: 'Nie znaleziono niezgodności' }, { status: 404 })
  const g = await requireCompanyAccess(nc.company_id, {
    module: 'nonconformities',
    permission: 'invoices',
    write: true,
  })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const { fields, error: invalid } = cleanNcInput(b, true)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  if ('project_id' in fields) fields.project_id = await ownProject(nc.company_id, (fields.project_id as string) ?? null)
  if ('product_unit_id' in fields)
    fields.product_unit_id = await belongs('product_units', (fields.product_unit_id as string) ?? null, nc.company_id)
  if ('purchase_order_id' in fields)
    fields.purchase_order_id = await belongs(
      'purchase_orders',
      (fields.purchase_order_id as string) ?? null,
      nc.company_id,
    )
  if ('photos' in b) fields.photos = cleanPhotos(b.photos, nc.company_id)
  const { error } = await createServiceRoleClient()
    .from('nonconformities')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id } = await params
  const nc = await load(id)
  if (!nc) return NextResponse.json({ error: 'Nie znaleziono niezgodności' }, { status: 404 })
  const g = await requireCompanyAccess(nc.company_id, {
    module: 'nonconformities',
    permission: 'invoices',
    write: true,
  })
  if (g.error) return g.error
  const { error } = await createServiceRoleClient().from('nonconformities').delete().eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

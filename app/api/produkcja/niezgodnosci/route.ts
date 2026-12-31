import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import {
  MISSING_TABLE,
  NC_BUCKET,
  belongs,
  cleanNcInput,
  cleanPhotos,
  dbError,
  isMissingTable,
  nextNumber,
  ownProject,
} from '@/lib/produkcja/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
const MAX_BYTES = 15 * 1024 * 1024

const safeName = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.-]+/g, '_')
    .slice(-100) || 'zdjecie.jpg'

/** GET /api/produkcja/niezgodnosci?company_id — rejestr niezgodności i reklamacji z listami do powiązań. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { module: 'nonconformities', view: 'invoices' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [{ data, error }, units, projects, orders] = await Promise.all([
    supabase
      .from('nonconformities')
      .select('*, projects(name), product_units(serial_number, product_name), purchase_orders(number, supplier_name)')
      .eq('company_id', companyId!)
      .order('detected_on', { ascending: false })
      .order('number_seq', { ascending: false })
      .limit(500),
    supabase
      .from('product_units')
      .select('id, serial_number, product_name')
      .eq('company_id', companyId!)
      .order('created_at', { ascending: false })
      .limit(500),
    supabase
      .from('projects')
      .select('id, name')
      .eq('company_id', companyId!)
      .order('created_at', { ascending: false })
      .limit(300),
    supabase
      .from('purchase_orders')
      .select('id, number, supplier_name')
      .eq('company_id', companyId!)
      .order('created_at', { ascending: false })
      .limit(300),
  ])
  if (error) {
    if (isMissingTable(error.message)) return NextResponse.json({ items: [], ready: false, message: MISSING_TABLE })
    return dbError(error.message)
  }
  return NextResponse.json({
    items: data ?? [],
    units: units.data ?? [],
    projects: projects.data ?? [],
    orders: orders.data ?? [],
    ready: true,
  })
}

/**
 * POST /api/produkcja/niezgodnosci
 *  { action: 'prepare', company_id, file_name, size } → adres wysyłki zdjęcia
 *  { company_id, title, kind, …, photos? } → nowa niezgodność (numer NZ/n/rok)
 */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { module: 'nonconformities', permission: 'invoices', write: true })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  if (b.action === 'prepare') {
    if (Number(b.size ?? 0) > MAX_BYTES)
      return NextResponse.json({ error: 'Zdjęcie może mieć najwyżej 15 MB' }, { status: 400 })
    const path = `niezgodnosci/${companyId}/${crypto.randomUUID().slice(0, 8)}/${safeName(String(b.file_name ?? 'zdjecie.jpg'))}`
    const { data, error } = await supabase.storage.from(NC_BUCKET).createSignedUploadUrl(path)
    if (error || !data)
      return NextResponse.json(
        { error: safeErrorText(error?.message) ?? 'Nie udało się przygotować wysyłki' },
        { status: 500 },
      )
    return NextResponse.json({ path: data.path, token: data.token })
  }
  const { fields, error: invalid } = cleanNcInput(b, false)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  fields.project_id = await ownProject(companyId!, (fields.project_id as string) ?? null)
  fields.product_unit_id = await belongs('product_units', (fields.product_unit_id as string) ?? null, companyId!)
  fields.purchase_order_id = await belongs('purchase_orders', (fields.purchase_order_id as string) ?? null, companyId!)
  fields.photos = cleanPhotos(b.photos, companyId!)
  for (let i = 0; i < 3; i++) {
    const n = await nextNumber('nonconformities', companyId!, 'NZ')
    const { data, error } = await supabase
      .from('nonconformities')
      .insert({
        ...fields,
        ...n,
        company_id: companyId,
        detected_by: fields.detected_by ?? g.access.user.name,
        created_by: g.access.user.id,
      })
      .select('id, number')
      .single()
    if (!error) return NextResponse.json(data)
    if (!/duplicate|unique/i.test(safeErrorText(error.message))) return dbError(error.message)
  }
  return NextResponse.json({ error: 'Nie udało się nadać numeru, spróbuj ponownie' }, { status: 409 })
}

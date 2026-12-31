import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { DEFAULT_STEPS } from '@/lib/produkcja/core'
import {
  cleanUnitInput,
  dbError,
  belongs,
  ownProject,
  replaceUnitChildren,
  MISSING_TABLE,
  isMissingTable,
} from '@/lib/produkcja/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/produkcja/karty?company_id&q= — karty produktów; q szuka też po numerze partii materiału (identyfikowalność). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { module: 'product_cards', view: 'invoices' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const q = (request.nextUrl.searchParams.get('q') ?? '')
    .trim()
    .replace(/[%,()*"\\:]/g, ' ')
    .slice(0, 80)
  let query = supabase
    .from('product_units')
    .select('*, projects(name)')
    .eq('company_id', companyId!)
    .order('created_at', { ascending: false })
    .limit(500)
  let byBatch: string[] = []
  if (q) {
    const { data: mats } = await supabase
      .from('product_unit_materials')
      .select('unit_id')
      .eq('company_id', companyId!)
      .or(`batch_number.ilike.%${q}%,certificate.ilike.%${q}%`)
      .limit(500)
    byBatch = [...new Set((mats ?? []).map(m => m.unit_id as string))]
    const ors = [
      `serial_number.ilike.%${q}%`,
      `product_name.ilike.%${q}%`,
      `buyer_name.ilike.%${q}%`,
      `order_ref.ilike.%${q}%`,
    ]
    if (byBatch.length) ors.push(`id.in.(${byBatch.join(',')})`)
    query = query.or(ors.join(','))
  }
  const [{ data, error }, { data: projects }, { data: products }, { data: ncs }] = await Promise.all([
    query,
    supabase
      .from('projects')
      .select('id, name, status')
      .eq('company_id', companyId!)
      .order('created_at', { ascending: false })
      .limit(300),
    supabase
      .from('invoice_products')
      .select('id, name')
      .eq('company_id', companyId!)
      .eq('kind', 'product')
      .eq('active', true)
      .order('name')
      .limit(500),
    supabase
      .from('nonconformities')
      .select('product_unit_id')
      .eq('company_id', companyId!)
      .neq('status', 'closed')
      .not('product_unit_id', 'is', null),
  ])
  if (error) {
    if (isMissingTable(error.message))
      return NextResponse.json({ units: [], projects: [], products: [], ready: false, message: MISSING_TABLE })
    return dbError(error.message)
  }
  const openNc = new Map<string, number>()
  for (const n of ncs ?? []) openNc.set(n.product_unit_id as string, (openNc.get(n.product_unit_id as string) ?? 0) + 1)
  return NextResponse.json({
    units: (data ?? []).map(u => ({
      ...u,
      open_nc: openNc.get(u.id as string) ?? 0,
      matched_by_batch: byBatch.includes(u.id as string),
    })),
    projects: projects ?? [],
    products: products ?? [],
    ready: true,
  })
}

/** POST /api/produkcja/karty — nowa karta (bez etapów dostaje listę proponowanych etapów i kontroli). */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { module: 'product_cards', permission: 'invoices', write: true })
  if (g.error) return g.error
  const { fields, error: invalid } = cleanUnitInput(b, false)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  if (fields.project_id) fields.project_id = await ownProject(companyId!, fields.project_id as string)
  if (fields.product_id) fields.product_id = await belongs('invoice_products', fields.product_id as string, companyId!)
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('product_units')
    .insert({ ...fields, company_id: companyId, created_by: g.access.user.id })
    .select('id')
    .single()
  if (error) {
    if (/duplicate|unique/i.test(error.message))
      return NextResponse.json({ error: 'Karta z tym numerem seryjnym już jest' }, { status: 409 })
    return dbError(error.message)
  }
  try {
    await replaceUnitChildren(companyId!, data.id as string, {
      steps: Array.isArray(b.steps) ? b.steps : DEFAULT_STEPS,
      ...(Array.isArray(b.materials) ? { materials: b.materials } : {}),
    })
  } catch (e) {
    return dbError((e as Error).message)
  }
  return NextResponse.json({ id: data.id })
}

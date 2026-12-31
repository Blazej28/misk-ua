import { apiError } from '@/lib/http/api-errors'
import { belongsToCompany } from '@/lib/db/belongs'
import { NextRequest, NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { productFromBody, withoutNewColumns, departmentBelongs } from './shared'
import { classifyProductDepartments } from '@/lib/invoicing/product-departments-server'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/products?company_id=…&q=…&all=1 — katalog produktów i usług. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  let q = supabase.from('invoice_products').select('*').eq('company_id', companyId!).order('name').limit(500)
  if (sp.get('all') !== '1') q = q.eq('active', true)
  const text = sp.get('q')?.trim()
  if (text) q = q.ilike('name', `%${text.replace(/[%_]/g, ' ')}%`)
  const { data, error } = await q
  if (error) return dbError(error.message)
  return NextResponse.json({ products: data ?? [] })
}

/** POST /api/invoicing/products — nowa pozycja katalogu. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = body.company_id as string | undefined
  const g = await guardCompany(companyId, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const parsed = productFromBody(body, true)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const supabase = createServiceRoleClient()
  if (!(await departmentBelongs(supabase, companyId!, parsed.row.department_id)))
    return apiError(400, 'unknown_department')
  // Zestaw materiałów tylko z tej firmy
  if (parsed.row.kit_id && !(await belongsToCompany('costing_kits', parsed.row.kit_id as string, companyId!)))
    return NextResponse.json({ error: 'Nieznany zestaw materiałów' }, { status: 400 })
  const { data, error } = await withoutNewColumns({ ...parsed.row, company_id: companyId }, row =>
    supabase.from('invoice_products').insert(row).select().single(),
  )
  if (error) return dbError(error.message)
  // Bez wybranego działu: AI dobierze go po zapisie (tylko w firmach z działami)
  if (data && !data.department_id)
    after(() =>
      classifyProductDepartments(companyId!, { productIds: [data.id], userId: g.user.id }).catch(() => undefined),
    )
  return NextResponse.json({ product: data })
}

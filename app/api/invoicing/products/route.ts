import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { productFromBody, withoutNewColumns } from './shared'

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
  const g = await guardCompany(companyId, 'invoices')
  if (g.error) return g.error
  const parsed = productFromBody(body, true)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { data, error } = await withoutNewColumns({ ...parsed.row, company_id: companyId }, row =>
    supabase.from('invoice_products').insert(row).select().single(),
  )
  if (error) return dbError(error.message)
  return NextResponse.json({ product: data })
}

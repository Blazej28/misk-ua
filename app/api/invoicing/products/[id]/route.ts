import { NextRequest, NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { productFromBody, withoutNewColumns, departmentBelongs } from '../shared'
import { classifyProductDepartments } from '@/lib/invoicing/product-departments-server'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('invoice_products').select('id, company_id').eq('id', id).maybeSingle()
  return data as { id: string; company_id: string } | null
}

/** PATCH /api/invoicing/products/[id] */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const row = await load(id)
  if (!row) return NextResponse.json({ error: 'Nie znaleziono pozycji' }, { status: 404 })
  const g = await guardCompany(row.company_id, 'invoices')
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const parsed = productFromBody(body, false)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const supabase = createServiceRoleClient()
  if (!(await departmentBelongs(supabase, row.company_id, parsed.row.department_id))) return NextResponse.json({ error: 'Nieznany dział' }, { status: 400 })
  const { data, error } = await withoutNewColumns({ ...parsed.row, updated_at: new Date().toISOString() }, row =>
    supabase.from('invoice_products').update(row).eq('id', id).select().single(),
  )
  if (error) return dbError(error.message)
  if (data && 'department_id' in parsed.row && !data.department_id) {
    after(() => classifyProductDepartments(row.company_id, { productIds: [data.id], userId: g.user.id }).catch(() => undefined))
  }
  return NextResponse.json({ product: data })
}

/** DELETE /api/invoicing/products/[id] — usuwa z katalogu (faktury zachowują swoje pozycje). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const row = await load(id)
  if (!row) return NextResponse.json({ error: 'Nie znaleziono pozycji' }, { status: 404 })
  const g = await guardCompany(row.company_id, 'invoices')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('invoice_products').delete().eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

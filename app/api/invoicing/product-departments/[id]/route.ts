import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompanyAdmin, dbError } from '@/lib/invoicing/api-guard'
import { cleanDepartmentName } from '@/lib/invoicing/product-departments'
import { loadDepartments } from '@/lib/invoicing/product-departments-server'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('product_departments')
    .select('id, company_id, is_fallback')
    .eq('id', id)
    .maybeSingle()
  return data as {
    id: string
    company_id: string
    is_fallback: boolean
  } | null
}

/** PATCH /api/invoicing/product-departments/[id] — zmiana nazwy lub kolejności (tylko administrator firmy). */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const row = await load(id)
  if (!row) return NextResponse.json({ error: 'Nie znaleziono działu' }, { status: 404 })
  const g = await guardCompanyAdmin(row.company_id)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const patch: Record<string, unknown> = {}
  if ('name' in body) {
    const name = cleanDepartmentName(body.name)
    if (!name) return NextResponse.json({ error: 'Podaj nazwę działu' }, { status: 400 })
    const others = (await loadDepartments(row.company_id)).filter(d => d.id !== id)
    if (others.some(d => d.name.toLowerCase() === name.toLowerCase()))
      return NextResponse.json({ error: 'Taki dział już jest' }, { status: 409 })
    patch.name = name
  }
  if ('sort' in body && !row.is_fallback) {
    const s = Number(body.sort)
    if (Number.isInteger(s) && s >= 0 && s < 99) patch.sort = s
  }
  if (!Object.keys(patch).length) return apiError(400, 'no_changes')
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('product_departments').update(patch).eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({
    departments: await loadDepartments(row.company_id),
  })
}

/** DELETE /api/invoicing/product-departments/[id] — usuwa dział; jego pozycje trafiają do „Inne” (nic nie ginie). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const row = await load(id)
  if (!row) return NextResponse.json({ error: 'Nie znaleziono działu' }, { status: 404 })
  const g = await guardCompanyAdmin(row.company_id)
  if (g.error) return g.error
  if (row.is_fallback) return NextResponse.json({ error: 'Działu „Inne” nie można usunąć' }, { status: 400 })
  const supabase = createServiceRoleClient()
  // Pozycje bez działu = „Inne”; znacznik AI zdejmujemy, żeby AI mogło dobrać im nowy dział
  const { error: upErr } = await supabase
    .from('invoice_products')
    .update({ department_id: null, department_ai: false })
    .eq('department_id', id)
  if (upErr) return dbError(upErr.message)
  const { error } = await supabase.from('product_departments').delete().eq('id', id)
  if (error) return dbError(error.message)
  return NextResponse.json({
    departments: await loadDepartments(row.company_id),
  })
}

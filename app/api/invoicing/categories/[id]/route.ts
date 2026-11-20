import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { cleanCategory } from '@/lib/invoicing/categories'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('invoice_categories').select('*').eq('id', id).maybeSingle()
  return data as { id: string; company_id: string } | null
}

/** PUT /api/invoicing/categories/[id] — body { name?, color?, sort_order? } */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const cat = await load(id)
  if (!cat) return NextResponse.json({ error: 'Nie znaleziono kategorii' }, { status: 404 })
  const g = await guardCompany(cat.company_id, 'invoices')
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const c = cleanCategory(body)
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (body.name !== undefined) {
    if (!c.name) return NextResponse.json({ error: 'Podaj nazwę kategorii' }, { status: 400 })
    update.name = c.name
  }
  if (c.color) update.color = c.color
  if (c.sort_order !== undefined && body.sort_order !== undefined) update.sort_order = c.sort_order
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('invoice_categories')
    .update(update)
    .eq('id', id)
    .select('id, company_id, name, color, sort_order')
    .single()
  if (error) {
    const dup = /duplicate key|uq_invoice_categories_name/i.test(error.message)
    return NextResponse.json({ error: dup ? 'Kategoria o tej nazwie już istnieje' : error.message }, { status: 400 })
  }
  return NextResponse.json({ category: data })
}

/** DELETE /api/invoicing/categories/[id] — faktury z tą kategorią zostają bez kategorii. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const cat = await load(id)
  if (!cat) return NextResponse.json({ error: 'Nie znaleziono kategorii' }, { status: 404 })
  const g = await guardCompany(cat.company_id, 'invoices')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('invoice_categories').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  return NextResponse.json({ ok: true })
}

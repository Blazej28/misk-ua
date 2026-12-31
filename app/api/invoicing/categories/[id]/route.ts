import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompanyAdmin } from '@/lib/invoicing/api-guard'
import { CATEGORY_COLUMNS, cleanCategory, toCategory } from '@/lib/invoicing/categories'
import { clampMonths, isSpreadMode } from '@/lib/reports/cost-spread'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('invoice_categories')
    .select('id, company_id, archived_at')
    .eq('id', id)
    .maybeSingle()
  return data as { id: string; company_id: string; archived_at: string | null } | null
}

/** Ile faktur i pozycji faktur ma przypisaną kategorię. */
async function usage(id: string): Promise<number> {
  const supabase = createServiceRoleClient()
  const [a, b] = await Promise.all([
    supabase.from('ksef_imported_invoices').select('id', { count: 'exact', head: true }).eq('category_id', id),
    supabase.from('invoice_line_allocations').select('id', { count: 'exact', head: true }).eq('category_id', id),
  ])
  return (a.count ?? 0) + (b.count ?? 0)
}

/**
 * PUT /api/invoicing/categories/[id] — body { name?, color?, sort_order?, archived?, cost_spread?, spread_months? }
 * cost_spread: 'one_time' | 'monthly' | 'spread' | null (null = wartość domyślna z nazwy kategorii)
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const cat = await load(id)
  if (!cat) return apiError(404, 'category_not_found')
  const g = await guardCompanyAdmin(cat.company_id)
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
  if (body.cost_spread !== undefined) {
    if (body.cost_spread === null || body.cost_spread === '') {
      update.cost_spread = null
      update.spread_months = null
    } else if (isSpreadMode(body.cost_spread)) {
      update.cost_spread = body.cost_spread
      update.spread_months = body.cost_spread === 'spread' ? clampMonths(body.spread_months) : null
    } else return NextResponse.json({ error: 'Zły sposób rozłożenia kosztu' }, { status: 400 })
  }
  if (typeof body.archived === 'boolean')
    update.archived_at = body.archived ? (cat.archived_at ?? new Date().toISOString()) : null
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('invoice_categories')
    .update(update)
    .eq('id', id)
    .select(CATEGORY_COLUMNS)
    .single()
  if (error) {
    const dup = /duplicate key|uq_invoice_categories_name/i.test(error.message)
    return NextResponse.json(
      { error: dup ? 'Kategoria o tej nazwie już istnieje' : safeErrorText(error.message) },
      { status: 400 },
    )
  }
  return NextResponse.json({ category: toCategory(data) })
}

/**
 * DELETE /api/invoicing/categories/[id]
 * - kategoria nieużyta: usuwa ją,
 * - ?replace_with=<id>: przenosi faktury i pozycje na wskazaną kategorię, potem usuwa,
 * - ?archive=1: archiwizuje (faktury zachowują kategorię, znika ona z list wyboru),
 * - kategoria użyta bez wyboru: 409, nic nie zmienia. Dane faktur nigdy nie są kasowane.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const cat = await load(id)
  if (!cat) return apiError(404, 'category_not_found')
  const g = await guardCompanyAdmin(cat.company_id)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const sp = request.nextUrl.searchParams
  const replaceWith = sp.get('replace_with')

  if (sp.get('archive') === '1') {
    const { error } = await supabase
      .from('invoice_categories')
      .update({ archived_at: cat.archived_at ?? new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', id)
    if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
    return NextResponse.json({ ok: true, archived: true })
  }

  if (replaceWith) {
    if (replaceWith === id) return NextResponse.json({ error: 'Wybierz inną kategorię' }, { status: 400 })
    const target = await load(replaceWith)
    if (!target || target.company_id !== cat.company_id)
      return NextResponse.json({ error: 'Nie znaleziono kategorii docelowej' }, { status: 400 })
    const [a, b] = await Promise.all([
      supabase
        .from('ksef_imported_invoices')
        .update({ category_id: replaceWith })
        .eq('category_id', id)
        .eq('company_id', cat.company_id),
      supabase
        .from('invoice_line_allocations')
        .update({ category_id: replaceWith })
        .eq('category_id', id)
        .eq('company_id', cat.company_id),
    ])
    const err = a.error ?? b.error
    if (err) return NextResponse.json({ error: safeErrorText(err?.message) }, { status: 400 })
  }

  const used = await usage(id)
  if (used > 0) {
    return NextResponse.json(
      { error: 'Kategoria jest przypisana do faktur. Zamień ją na inną albo zarchiwizuj.', in_use: used },
      { status: 409 },
    )
  }
  const { error } = await supabase.from('invoice_categories').delete().eq('id', id)
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
  return NextResponse.json({ ok: true })
}

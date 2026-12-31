import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompanyAdmin } from '@/lib/invoicing/api-guard'
import { cleanCategory } from '@/lib/invoicing/categories'
import { SCOPE_COLUMNS, toScope } from '@/lib/invoicing/scopes'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('invoice_scopes')
    .select('id, company_id, archived_at')
    .eq('id', id)
    .maybeSingle()
  return data as { id: string; company_id: string; archived_at: string | null } | null
}

async function usage(id: string): Promise<number> {
  const supabase = createServiceRoleClient()
  const [a, b] = await Promise.all([
    supabase.from('ksef_imported_invoices').select('id', { count: 'exact', head: true }).eq('scope_id', id),
    supabase.from('invoice_line_allocations').select('id', { count: 'exact', head: true }).eq('scope_id', id),
  ])
  return (a.count ?? 0) + (b.count ?? 0)
}

/** PUT /api/invoicing/scopes/[id] — body { name?, color?, sort_order?, archived? } */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const s = await load(id)
  if (!s) return apiError(404, 'scope_not_found')
  const g = await guardCompanyAdmin(s.company_id, 'projects')
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const c = cleanCategory(body)
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (body.name !== undefined) {
    if (!c.name) return NextResponse.json({ error: 'Podaj nazwę zakresu' }, { status: 400 })
    update.name = c.name
  }
  if (c.color) update.color = c.color
  if (c.sort_order !== undefined && body.sort_order !== undefined) update.sort_order = c.sort_order
  if (typeof body.archived === 'boolean')
    update.archived_at = body.archived ? (s.archived_at ?? new Date().toISOString()) : null
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('invoice_scopes')
    .update(update)
    .eq('id', id)
    .select(SCOPE_COLUMNS)
    .single()
  if (error) {
    const dup = /duplicate key|uq_invoice_scopes_name/i.test(error.message)
    return NextResponse.json(
      { error: dup ? 'Zakres o tej nazwie już istnieje' : safeErrorText(error.message) },
      { status: 400 },
    )
  }
  return NextResponse.json({ category: toScope(data) })
}

/**
 * DELETE /api/invoicing/scopes/[id]
 * Nieużyty: usuwa. ?replace_with=<id>: przenosi faktury i pozycje na inny zakres, potem usuwa.
 * ?archive=1: archiwizuje. Użyty bez wyboru: 409. Dane faktur nigdy nie są kasowane.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const s = await load(id)
  if (!s) return apiError(404, 'scope_not_found')
  const g = await guardCompanyAdmin(s.company_id, 'projects')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const sp = request.nextUrl.searchParams
  const replaceWith = sp.get('replace_with')

  if (sp.get('archive') === '1') {
    const { error } = await supabase
      .from('invoice_scopes')
      .update({ archived_at: s.archived_at ?? new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', id)
    if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
    return NextResponse.json({ ok: true, archived: true })
  }

  if (replaceWith) {
    if (replaceWith === id) return NextResponse.json({ error: 'Wybierz inny zakres' }, { status: 400 })
    const target = await load(replaceWith)
    if (!target || target.company_id !== s.company_id)
      return NextResponse.json({ error: 'Nie znaleziono zakresu docelowego' }, { status: 400 })
    const [a, b] = await Promise.all([
      supabase
        .from('ksef_imported_invoices')
        .update({ scope_id: replaceWith })
        .eq('scope_id', id)
        .eq('company_id', s.company_id),
      supabase
        .from('invoice_line_allocations')
        .update({ scope_id: replaceWith })
        .eq('scope_id', id)
        .eq('company_id', s.company_id),
    ])
    const err = a.error ?? b.error
    if (err) return NextResponse.json({ error: safeErrorText(err?.message) }, { status: 400 })
  }

  const used = await usage(id)
  if (used > 0) {
    return NextResponse.json(
      { error: 'Zakres jest przypisany do faktur. Zamień go na inny albo zarchiwizuj.', in_use: used },
      { status: 409 },
    )
  }
  const { error } = await supabase.from('invoice_scopes').delete().eq('id', id)
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
  return NextResponse.json({ ok: true })
}

import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompanyAdmin } from '@/lib/invoicing/api-guard'
import { APPROVAL_TABLE, invalidPathRefs } from '@/lib/approvals/server'
import { parsePathBody } from '@/lib/approvals/parse'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

async function load(id: string) {
  const { data } = await createServiceRoleClient()
    .from('approval_paths')
    .select('id, company_id, kind')
    .eq('id', id)
    .maybeSingle()
  return data
}

/** PATCH /api/approvals/paths/[id] – zmiana ścieżki (rodzaju nie zmieniamy). */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const path = await load(id)
  if (!path) return NextResponse.json({ error: 'Nie znaleziono ścieżki' }, { status: 404 })
  const g = await guardCompanyAdmin(path.company_id)
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const p = parsePathBody({ ...b, kind: path.kind })
  if ('error' in p) return NextResponse.json({ error: p.error }, { status: 400 })
  if (!p.name) return NextResponse.json({ error: 'Wpisz nazwę ścieżki' }, { status: 400 })
  if (!p.steps.length)
    return NextResponse.json({ error: 'Dodaj co najmniej jeden etap z osobą akceptującą' }, { status: 400 })
  const bad = await invalidPathRefs(path.company_id, {
    ...p,
    category_id: path.kind === 'sale' ? null : p.category_id,
  })
  if (bad) return NextResponse.json({ error: bad }, { status: 400 })
  const { kind: _k, ...rest } = p
  void _k
  const { error } = await createServiceRoleClient()
    .from('approval_paths')
    .update({
      ...rest,
      category_id: path.kind === 'sale' ? null : rest.category_id,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}

/** DELETE /api/approvals/paths/[id] – usuwa ścieżkę bez faktur w trakcie akceptacji. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const path = await load(id)
  if (!path) return NextResponse.json({ error: 'Nie znaleziono ścieżki' }, { status: 404 })
  const g = await guardCompanyAdmin(path.company_id)
  if (g.error) return g.error
  const sb = createServiceRoleClient()
  const table = APPROVAL_TABLE[path.kind === 'sale' ? 'sale' : 'ksef']
  const { count } = await sb
    .from(table)
    .select('id', { count: 'exact', head: true })
    .eq('approval_path_id', id)
    .eq('approval_status', 'pending')
  if (count) {
    return NextResponse.json(
      {
        error: `Na tej ścieżce ${count === 1 ? 'czeka 1 faktura' : `czeka faktur: ${count}`}. Wyłącz ścieżkę (nowe faktury nie będą na nią trafiać) albo dokończ akceptację.`,
      },
      { status: 400 },
    )
  }
  const { error } = await sb.from('approval_paths').delete().eq('id', id)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}

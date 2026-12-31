import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { expenseFields } from '@/lib/invoicing/projects'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string; expenseId: string }> }

async function load(id: string, expenseId: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('project_expenses').select('*').eq('id', expenseId).maybeSingle()
  return data && data.project_id === id ? (data as { company_id: string } & Record<string, unknown>) : null
}

/** PUT …/expenses/[expenseId] — poprawka wydatku. */
export async function PUT(request: NextRequest, { params }: Params) {
  const { id, expenseId } = await params
  const e = await load(id, expenseId)
  if (!e) return NextResponse.json({ error: 'Nie znaleziono wydatku' }, { status: 404 })
  const g = await guardCompany(e.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const fields = expenseFields({ ...e, ...body })
  if (!fields) return NextResponse.json({ error: 'Podaj opis i kwotę wydatku' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('project_expenses')
    .update(fields)
    .eq('id', expenseId)
    .select('*')
    .single()
  if (error) return dbError(error.message)
  return NextResponse.json({ expense: data })
}

/** DELETE …/expenses/[expenseId] — usuwa wydatek. */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { id, expenseId } = await params
  const e = await load(id, expenseId)
  if (!e) return NextResponse.json({ error: 'Nie znaleziono wydatku' }, { status: 404 })
  const g = await guardCompany(e.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('project_expenses').delete().eq('id', expenseId)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}

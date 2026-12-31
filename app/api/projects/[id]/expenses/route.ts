import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { expenseFields, type Project } from '@/lib/invoicing/projects'

export const dynamic = 'force-dynamic'

/** POST /api/projects/[id]/expenses — wydatek bez faktury { expense_date, title, contractor, payment_method, amount, notes }. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: p } = await supabase.from('projects').select('*').eq('id', id).maybeSingle()
  if (!p) return apiError(404, 'project_not_found')
  const project = p as Project
  const g = await guardCompany(project.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const fields = expenseFields(body)
  if (!fields) return NextResponse.json({ error: 'Podaj opis i kwotę wydatku' }, { status: 400 })
  const { data, error } = await supabase
    .from('project_expenses')
    .insert({ ...fields, project_id: id, company_id: project.company_id, created_by: g.user.id })
    .select('*')
    .single()
  if (error) return dbError(error.message)
  return NextResponse.json({ expense: data })
}

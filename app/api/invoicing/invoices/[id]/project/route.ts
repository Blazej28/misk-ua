import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { setDraftProject } from '@/lib/invoicing/protocol-draft'
import { loadInvoice } from '../shared'

export const dynamic = 'force-dynamic'

/**
 * GET /api/invoicing/invoices/[id]/project — projekt szkicu z protokołu: przypisany projekt, propozycja
 * nowego projektu (budowa z protokołu, której nie ma na liście) i aktywne projekty firmy do wyboru.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id, undefined, undefined, 'projects')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const sp = (inv.source_protocol ?? null) as { project_how?: string | null; project_suggestion?: string | null } | null
  const projectId = (inv.project_id as string | null) ?? null
  const [{ data: current }, { data: list }] = await Promise.all([
    projectId
      ? supabase.from('projects').select('id, name').eq('id', projectId).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from('projects')
      .select('id, name')
      .eq('company_id', inv.company_id)
      .eq('status', 'active')
      .order('name')
      .limit(200),
  ])
  return NextResponse.json({
    project: current ?? null,
    how: current ? (sp?.project_how ?? null) : null,
    suggestion: current ? null : (sp?.project_suggestion ?? null),
    options: list ?? [],
  })
}

/**
 * POST /api/invoicing/invoices/[id]/project — tylko szkic:
 *  { create: true, name } zakłada projekt (albo bierze istniejący o tej samej nazwie) i przypisuje do niego fakturę,
 *  { project_id } przypisuje do istniejącego projektu, { project_id: null } odpina projekt.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  if (inv.status !== 'draft')
    return NextResponse.json({ error: 'Projekt wystawionej faktury zmienisz w edycji faktury' }, { status: 400 })
  const body = (await request.json().catch(() => ({}))) as { create?: unknown; name?: unknown; project_id?: unknown }
  let r
  if (body.create === true) {
    const name = typeof body.name === 'string' ? body.name.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
    if (!name) return NextResponse.json({ error: 'Podaj nazwę projektu' }, { status: 400 })
    r = await setDraftProject(id, name, true)
  } else if (typeof body.project_id === 'string' && body.project_id) {
    r = await setDraftProject(id, null, false, body.project_id)
  } else if (body.project_id === null) {
    r = await setDraftProject(id, null, false)
  } else {
    return apiError(400, 'unknown_operation')
  }
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 })
  return NextResponse.json({ project: r.id ? { id: r.id, name: r.name } : null })
}

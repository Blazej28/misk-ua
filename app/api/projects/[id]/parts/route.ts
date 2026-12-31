import { NextRequest, NextResponse } from 'next/server'
import { canAccessCompany } from '@/lib/auth/company-access'
import { apiError } from '@/lib/http/api-errors'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { divideCost, loadParts } from '@/lib/projects/parts'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const UUID = /^[0-9a-f-]{36}$/i
type Ctx = { params: Promise<{ id: string }> }

async function loadProject(id: string) {
  if (!UUID.test(id)) return null
  const { data } = await createServiceRoleClient()
    .from('projects')
    .select('id, name, company_id')
    .eq('id', id)
    .maybeSingle()
  return data as { id: string; name: string; company_id: string } | null
}

/** GET — części projektu (budowy, magazyny, noclegi) z sumami i koszty czekające na rozdzielenie. */
export async function GET(_request: NextRequest, { params }: Ctx) {
  const p = await loadProject((await params).id)
  if (!p) return apiError(404, 'project_not_found')
  const g = await guardCompany(p.company_id, undefined, undefined, 'projects')
  if (g.error) return g.error
  try {
    return NextResponse.json(await loadParts(p))
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** POST { invoice_id, shares: [{ project_id, net }] } — rozdziela koszt projektu na części; reszta zostaje na projekcie. */
export async function POST(request: NextRequest, { params }: Ctx) {
  const p = await loadProject((await params).id)
  if (!p) return apiError(404, 'project_not_found')
  // Zapis w Projektach i w Zakupach: potrzebne oba uprawnienia (jak przy „KILKA”)
  const g = await guardCompany(p.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  if (!(await canAccessCompany(g.user, p.company_id, { permission: 'documents', write: true })))
    return apiError(403, 'forbidden')
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const invoiceId = typeof body.invoice_id === 'string' && UUID.test(body.invoice_id) ? body.invoice_id : null
  if (!invoiceId) return NextResponse.json({ error: 'Wybierz fakturę.' }, { status: 400 })
  const shares = (Array.isArray(body.shares) ? body.shares.slice(0, 200) : []).map((s: Record<string, unknown>) => ({
    project_id: typeof s?.project_id === 'string' && UUID.test(s.project_id) ? s.project_id : '',
    // Korekta na minus też trafia na część (w całości)
    net: Number(String(s?.net ?? 0)),
  }))
  if (shares.some(s => !s.project_id)) return apiError(400, 'project_not_found')
  if (shares.some(s => !Number.isFinite(s.net))) return NextResponse.json({ error: 'Sprawdź kwoty.' }, { status: 400 })
  try {
    const error = await divideCost(p, invoiceId, shares)
    return error ? NextResponse.json({ error }, { status: 400 }) : NextResponse.json({ ok: true })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess, jsonError } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { decideLateAlert } from '@/lib/documents/photo-review'

export const dynamic = 'force-dynamic'

/** GET /api/documents/late-alerts?companyId=…[&all=1] — alarmy: dokumenty zatwierdzone za okresy już rozliczone */
export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams
  const companyId = sp.get('companyId')
  const g = await requireCompanyAccess(companyId, { view: 'documents' })
  if (g.error) return g.error
  let q = createServiceRoleClient()
    .from('late_document_alerts')
    .select('*')
    .eq('company_id', companyId!)
    .order('created_at', { ascending: false })
    .limit(50)
  if (sp.get('all') !== '1') q = q.eq('status', 'open')
  const { data, error } = await q
  if (error) return NextResponse.json({ alerts: [] })
  return NextResponse.json({ alerts: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}

/**
 * PATCH /api/documents/late-alerts { companyId, id, decision: 'correction'|'current_period'|'declaration'|'none', note? }
 * Decyzja księgowej. 'current_period' przy zakupie przenosi go do bieżącego miesiąca; pozostałe tylko zapisują decyzję.
 */
export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    companyId?: string
    id?: string
    decision?: string
    note?: string
  }
  const g = await requireCompanyAccess(body.companyId, { permission: 'invoices', write: true })
  if (g.error) return g.error
  const id = body.id
  if (!id || !['correction', 'current_period', 'declaration', 'none'].includes(body.decision ?? ''))
    return jsonError(400, 'Wybierz decyzję')
  const r = await decideLateAlert({
    companyId: body.companyId!,
    id,
    decision: body.decision as 'correction' | 'current_period' | 'declaration' | 'none',
    note: typeof body.note === 'string' ? body.note.slice(0, 1000) : null,
    userId: g.access.user.id,
  })
  if ('error' in r) return jsonError(400, r.error ?? 'Nie udało się zapisać decyzji')
  return NextResponse.json(r)
}

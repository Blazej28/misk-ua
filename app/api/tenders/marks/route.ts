import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'

export const dynamic = 'force-dynamic'

/** POST /api/tenders/marks { company_id, tender_id, status: 'watch'|'bid'|'hidden'|null } — oznaczenie przetargu w firmie. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  const tenderId = typeof body.tender_id === 'string' ? body.tender_id : ''
  if (!/^[0-9a-f-]{36}$/i.test(tenderId)) return NextResponse.json({ error: 'Brak przetargu' }, { status: 400 })
  const db = createServiceRoleClient()
  const status = body.status
  if (status === null || status === '') {
    const { error } = await db.from('public_tender_marks').delete().eq('company_id', companyId!).eq('tender_id', tenderId)
    if (error) return dbError(error.message)
    return NextResponse.json({ ok: true, status: null })
  }
  if (status !== 'watch' && status !== 'bid' && status !== 'hidden') return NextResponse.json({ error: 'Nieznany status' }, { status: 400 })
  const { error } = await db
    .from('public_tender_marks')
    .upsert({ company_id: companyId, tender_id: tenderId, status, created_by: g.user.id, updated_at: new Date().toISOString() }, { onConflict: 'company_id,tender_id' })
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true, status })
}

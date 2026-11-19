import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser, hasCompanyAccess } from '@/lib/session'
import { syncCompanyInvoices } from '@/lib/ksef/sync-company'

export const maxDuration = 60

/** POST /api/ksef/inbox/sync { company_id, days_back? } — „Pobierz teraz”. */
export async function POST(request: NextRequest) {
  const user = await getRequestUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  if (!companyId) return NextResponse.json({ error: 'Brak company_id' }, { status: 400 })
  if (!(await hasCompanyAccess(user.id, companyId, user.role))) {
    return NextResponse.json({ error: 'Brak dostępu do firmy' }, { status: 403 })
  }
  const daysBack = Number(body.days_back) || undefined
  const result = await syncCompanyInvoices(createServiceRoleClient(), companyId, {
    trigger: 'manual',
    userId: user.id,
    daysBack,
  })
  return NextResponse.json(result, { status: result.status === 'error' ? 502 : 200 })
}

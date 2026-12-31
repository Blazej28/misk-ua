import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { moduleFlags } from '@/lib/modules'

export const dynamic = 'force-dynamic'

/** GET /api/nimda/onboarding – profile działalności firm z onboardingu (tylko superadmin). */
export async function GET() {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('company_onboarding')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(500)
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01')
      return jsonError(503, 'Brak tabeli company_onboarding: uruchom w Supabase skrypt 175-onboarding-firmy.sql.')
    return apiError(500, 'database')
  }
  const ids = (data ?? []).map(r => r.company_id as string)
  const { data: companies } = ids.length
    ? await supabase
        .from('companies')
        .select('id, name, nip, pkd_main, disabled_modules, created_at, deleted_at')
        .in('id', ids)
    : { data: [] }
  const byId = new Map((companies ?? []).map(c => [c.id as string, c]))
  const items = (data ?? [])
    .map(r => {
      const c = byId.get(r.company_id as string)
      if (!c || c.deleted_at) return null
      return {
        ...r,
        company: { id: c.id, name: c.name, nip: c.nip, pkd_main: c.pkd_main, created_at: c.created_at },
        modules: moduleFlags(c.disabled_modules as string[] | null),
      }
    })
    .filter(Boolean)
  return NextResponse.json({ items }, { headers: { 'Cache-Control': 'no-store' } })
}

/** PATCH { companyId, required } – zwolnienie z obowiązkowego onboardingu (albo przywrócenie). */
export async function PATCH(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = await request.json().catch(() => ({}))
  if (typeof body?.companyId !== 'string' || typeof body?.required !== 'boolean') return jsonError(400, 'Brak danych')
  const { error } = await createServiceRoleClient()
    .from('company_onboarding')
    .update({ required: body.required, updated_at: new Date().toISOString() })
    .eq('company_id', body.companyId)
  if (error) return apiError(500, 'save_failed')
  return NextResponse.json({ success: true })
}

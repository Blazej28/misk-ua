import { NextRequest, NextResponse } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { companyIdsForUser, requireUser } from '@/lib/auth/company-access'
import type { SessionUser } from '@/lib/session'

export const dynamic = 'force-dynamic'

/** Firmy zalogowanej osoby (bez usuniętych i bez firm z samą rolą Pracownik), po nazwie. Superadmin: brak listy. */
async function myCompanies(user: SessionUser) {
  const ids = (await companyIdsForUser(user)) ?? []
  if (!ids.length) return []
  const { data } = await createServiceRoleClient()
    .from('companies')
    .select('id, name')
    .in('id', ids)
    .is('deleted_at', null)
    .order('name')
  return (data ?? []) as { id: string; name: string }[]
}

/**
 * GET /api/me/wa-default-company → { companies, companyId }: firma, do której trafia wiadomość z WhatsAppa
 * bez nazwy firmy (null = firma z ostatniej rozmowy).
 */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  const [companies, { data }] = await Promise.all([
    myCompanies(u.user),
    createServiceRoleClient().from('users').select('wa_default_company_id').eq('id', u.user.id).maybeSingle(),
  ])
  const id = (data as { wa_default_company_id?: string | null } | null)?.wa_default_company_id ?? null
  return NextResponse.json(
    { companies, companyId: companies.some(c => c.id === id) ? id : null },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** PUT /api/me/wa-default-company { companyId } → ustawia firmę domyślną (null = firma z ostatniej rozmowy). */
export async function PUT(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = (await request.json().catch(() => ({}))) as { companyId?: unknown }
  const companyId = typeof body.companyId === 'string' && body.companyId ? body.companyId : null
  if (companyId) {
    const companies = await myCompanies(u.user)
    if (!companies.some(c => c.id === companyId)) {
      return apiError(403, 'company_forbidden')
    }
  }
  const { error } = await createServiceRoleClient()
    .from('users')
    .update({ wa_default_company_id: companyId, updated_at: new Date().toISOString() })
    .eq('id', u.user.id)
  if (error) return apiError(500, 'server')
  return NextResponse.json({ companyId })
}

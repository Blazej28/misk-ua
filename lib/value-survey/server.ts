import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSession, isDemoMode } from '@/lib/session'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { industryForCompany } from '@/lib/invoicing/industry-categories'
import { surveyMode, type SurveyMode } from './core'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * MISK-006 – kto bierze udział w pomiarze: tylko Właściciel firmy w koncie demo albo w trybie testowym.
 * Dla wszystkich innych zwracamy null i niczego nie zapisujemy.
 */
export async function surveyParticipant(
  companyId: string | null | undefined,
): Promise<{ userId: string; companyId: string; mode: SurveyMode } | null> {
  if (!companyId) return null
  const session = await getSession()
  if (!session) return null
  // Szybko odrzucamy zwykłe konta, zanim zapytamy bazę
  if (!session.demo && !isDemoMode()) return null
  const a = await requireCompanyAccess(companyId, { write: false })
  if (a.error) return null
  const { access } = a
  const mode = surveyMode({
    demoSession: session.demo === true,
    testMode: isDemoMode(),
    superAdmin: access.isSuperAdmin,
    preview: !!access.previewBy,
  })
  if (!mode || access.role !== 'company_owner') return null
  return { userId: access.user.id, companyId, mode }
}

/** Branża z danych firmy (PKD). null = brak kodu PKD – wtedy pytamy w ankiecie. */
export async function companyIndustry(companyId: string): Promise<string | null> {
  const { data } = await createServiceRoleClient()
    .from('companies')
    .select('pkd_main, pkd_codes')
    .eq('id', companyId)
    .maybeSingle()
  if (!data) return null
  const c = data as { pkd_main?: string | null; pkd_codes?: unknown }
  const hasCodes = !!(c.pkd_main && String(c.pkd_main).trim()) || (Array.isArray(c.pkd_codes) && c.pkd_codes.length > 0)
  if (!hasCodes) return null
  const k = industryForCompany(c)
  return k === 'ogolna' ? 'inna' : k
}

/** Panele, na których osoba pracowała w tej firmie (do kolejności modułów w pytaniu 2). */
export async function activityPaths(userId: string, companyId: string): Promise<{ path: string; seconds: number }[]> {
  const { data } = await allRows(
    createServiceRoleClient()
      .from('user_activity_daily')
      .select('path, seconds')
      .eq('user_id', userId)
      .eq('company_id', companyId),
  )
  return (data ?? []) as { path: string; seconds: number }[]
}

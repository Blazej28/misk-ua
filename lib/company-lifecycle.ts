import { apiError } from '@/lib/http/api-errors'
import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser, type SessionUser } from '@/lib/session'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * Miękkie usuwanie podmiotów i uprawnienia superadmina.
 *
 * Usunięcie przez właściciela tylko ukrywa firmę (companies.deleted_at).
 * Dane zostają w bazie do decyzji superadmina: przywrócenie, przedłużenie
 * przechowywania albo trwałe usunięcie (po wpisaniu NIP dla potwierdzenia).
 * Każda decyzja trafia do company_admin_events.
 */

export const DEFAULT_RETENTION_DAYS = 30

export type CompanyEventAction = 'deleted' | 'restored' | 'retention_set' | 'purged' | 'superadmin_access'

/** Zwraca użytkownika z rolą super_admin (sprawdzaną w bazie) albo odpowiedź 401/403. */
export async function requireSuperAdmin(): Promise<
  { user: SessionUser; error?: undefined } | { user?: undefined; error: NextResponse }
> {
  const user = await getSessionUser()
  if (!user) {
    return { error: apiError(401, 'login') }
  }
  if (user.role !== 'super_admin') {
    return {
      error: NextResponse.json({ success: false, error: 'Tylko superadmin ma dostęp' }, { status: 403 }),
    }
  }
  return { user }
}

export async function logCompanyEvent(params: {
  company: { id: string; name?: string | null; nip?: string | null }
  action: CompanyEventAction
  actor: { id: string; name?: string | null }
  details?: Record<string, unknown>
}) {
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('company_admin_events').insert({
    company_id: params.company.id,
    company_name: params.company.name ?? null,
    company_nip: params.company.nip ?? null,
    action: params.action,
    actor_id: params.actor.id,
    actor_name: params.actor.name ?? null,
    details: params.details ?? {},
  })
  if (error) console.error('[company-lifecycle] event log failed:', error.message)
}

/** Ukrywa firmę i ustawia termin przechowywania danych (domyślnie +30 dni). */
export async function softDeleteCompany(
  companyId: string,
  actor: { id: string; name?: string | null },
  reason?: string | null,
  actorRole?: string,
): Promise<{ success: boolean; error?: string; status?: number }> {
  const supabase = createServiceRoleClient()
  const { data: company } = await supabase
    .from('companies')
    .select('id, name, nip, deleted_at')
    .eq('id', companyId)
    .maybeSingle()
  if (!company) return { success: false, error: 'Firma nie znaleziona', status: 404 }
  if (company.deleted_at) return { success: false, error: 'Firma jest już usunięta', status: 409 }

  const now = new Date()
  const retainUntil = new Date(now.getTime() + DEFAULT_RETENTION_DAYS * 86400000)
  const { error } = await supabase
    .from('companies')
    .update({
      deleted_at: now.toISOString(),
      deleted_by: actor.id,
      deleted_reason: reason?.trim() || null,
      retain_until: retainUntil.toISOString(),
      updated_at: now.toISOString(),
    })
    .eq('id', companyId)
  if (error) return { success: false, error: safeErrorText(error.message), status: 500 }

  await logCompanyEvent({
    company,
    action: 'deleted',
    actor,
    details: { reason: reason?.trim() || null, retain_until: retainUntil.toISOString(), actor_role: actorRole ?? null },
  })
  return { success: true }
}

/** Czy firma jest usunięta (miękko). */
export function isDeleted(c: { deleted_at?: string | null } | null | undefined): boolean {
  return !!c?.deleted_at
}

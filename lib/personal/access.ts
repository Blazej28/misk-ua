import { createServiceRoleClient } from '@/lib/supabase/server'

/** Prosty test adresu e-mail (bez wysyłki). */
export const isEmail = (v: unknown): v is string => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) && v.length <= 200

/**
 * Czyje konto prywatne obsługujemy w tym zapytaniu.
 * Bez `owner` (albo owner = ja) → własne. Inaczej tylko księgowa z aktywnym dostępem od właściciela
 * (dostęp nadany na jej e-mail). Superadmin NIE ma tu wyjątku: dane prywatne widzi tylko właściciel i wskazana księgowa.
 */
export async function resolvePersonalOwner(
  user: { id: string; email: string },
  owner: string | null | undefined,
): Promise<{ ownerId: string; asAdvisor: boolean } | null> {
  if (!owner || owner === user.id) return { ownerId: user.id, asAdvisor: false }
  if (!user.email) return null
  const ok = await hasAdvisorAccess(owner, user.email)
  return ok ? { ownerId: owner, asAdvisor: true } : null
}

export async function hasAdvisorAccess(ownerId: string, email: string): Promise<boolean> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('personal_access_grants')
    .select('id')
    .eq('owner_user_id', ownerId)
    .eq('status', 'active')
    .ilike('advisor_email', email.trim().replace(/[%_\\]/g, m => `\\${m}`))
    .limit(1)
  if (error) return false
  return !!data?.length
}

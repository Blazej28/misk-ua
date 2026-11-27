import { createServiceRoleClient } from '@/lib/supabase/server'
import { normalizePhone, phoneVariants } from '@/lib/phone'

/**
 * Prywatność rozmów z MiSKA na WhatsApp: każdy widzi tylko swoją rozmowę (wiadomości z własnego numeru
 * i odpowiedzi na nie). Cudze rozmowy widzi wyłącznie superadmin w trybie superadmina, czyli w firmie,
 * której nie jest członkiem (albo w widoku wszystkich firm). We własnej firmie superadmin widzi tylko
 * swoje rozmowy, jak każdy inny użytkownik.
 */
export function canSeeAllWhatsApp(isSuperAdmin: boolean, memberOfCompany = false): boolean {
  return isSuperAdmin && !memberOfCompany
}

/** Czy użytkownik ma własny wpis w firmie (nie wchodzi do niej jako superadmin). */
export async function isCompanyMember(userId: string, companyId: string): Promise<boolean> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('id')
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .limit(1)
  return (data ?? []).length > 0
}

/** Cudze rozmowy w danej firmie (albo we wszystkich, gdy companyId brak): tylko superadmin spoza firmy. */
export async function canSeeOthersWhatsApp(
  userId: string,
  isSuperAdmin: boolean,
  companyId: string | null | undefined,
): Promise<boolean> {
  if (!isSuperAdmin) return false
  if (!companyId) return true
  return canSeeAllWhatsApp(true, await isCompanyMember(userId, companyId))
}

/** Zapisy numeru użytkownika, pod którymi może występować w whatsapp_messages.user_phone. */
export async function ownWhatsAppPhones(userId: string): Promise<string[]> {
  const { data } = await createServiceRoleClient().from('users').select('phone').eq('id', userId).maybeSingle()
  const p = data?.phone ? normalizePhone(data.phone) : null
  return p ? phoneVariants(p) : []
}

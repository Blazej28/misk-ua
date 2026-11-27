import { createServiceRoleClient } from '@/lib/supabase/server'
import { normalizePhone, phoneVariants } from '@/lib/phone'

/**
 * Prywatność rozmów z MiSKA na WhatsApp: każdy widzi tylko swoją rozmowę (wiadomości z własnego numeru
 * i odpowiedzi na nie). Cudze rozmowy widzi wyłącznie superadmin.
 */
export function canSeeAllWhatsApp(isSuperAdmin: boolean): boolean {
  return isSuperAdmin
}

/** Zapisy numeru użytkownika, pod którymi może występować w whatsapp_messages.user_phone. */
export async function ownWhatsAppPhones(userId: string): Promise<string[]> {
  const { data } = await createServiceRoleClient().from('users').select('phone').eq('id', userId).maybeSingle()
  const p = data?.phone ? normalizePhone(data.phone) : null
  return p ? phoneVariants(p) : []
}

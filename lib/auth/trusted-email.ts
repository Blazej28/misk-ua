import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Czy e-mail konta może służyć do dopasowań „po adresie” (dostęp doradcy do konta prywatnego,
 * udziały inwestora). Konto demo zakłada się na dowolny adres bez potwierdzenia, więc jego e-mail
 * nie daje dostępu do niczyich danych. Przy błędzie odczytu – nie ufamy.
 */
export async function emailTrustedForMatching(userId: string): Promise<boolean> {
  const { data, error } = await createServiceRoleClient().from('users').select('is_demo').eq('id', userId).maybeSingle()
  if (error || !data) return false
  return (data as { is_demo?: boolean | null }).is_demo !== true
}

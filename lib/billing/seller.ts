import { createServiceRoleClient } from '@/lib/supabase/server'

export const BILLING_COMPANY_SETTING = 'billing_company_id'
// Domyślny wystawca: V TASK sp. z o.o. – operator MiSK (decyzja właściciela 17.12.2026, D-01).
// Od 15 do 17.12.2026 domyślnie THE GOLDFISH (NIP 7712928529); w tym czasie nie wystawiono żadnej faktury za MiSK.
// Inną firmę ustawia się w Rozliczeniach („Firma wystawiająca”), zapis w system_settings.billing_company_id.
const DEFAULT_BILLING_NIP = '9542901862'

/** Firma wystawiająca faktury za korzystanie z aplikacji (domyślnie V TASK). */
export async function billingCompany() {
  const supabase = createServiceRoleClient()
  const { data: s } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', BILLING_COMPANY_SETTING)
    .maybeSingle()
  if (s?.value) {
    const { data } = await supabase.from('companies').select('id, name, nip').eq('id', s.value).maybeSingle()
    if (data) return data
  }
  const { data } = await supabase
    .from('companies')
    .select('id, name, nip')
    .eq('nip', DEFAULT_BILLING_NIP)
    .is('deleted_at', null)
    .limit(1)
  return data?.[0] ?? null
}

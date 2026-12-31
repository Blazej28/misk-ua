import { createServiceRoleClient } from '@/lib/supabase/server'

/** Nazwa, adres i telefon firmy (telefon z ustawień faktur) – na wydruki i strony klienta modułów branżowych. */
export async function companyContact(companyId: string) {
  const db = createServiceRoleClient()
  const [{ data: c }, { data: s }] = await Promise.all([
    db.from('companies').select('name, address, postal_code, city').eq('id', companyId).maybeSingle(),
    db.from('invoice_settings').select('seller_phone').eq('company_id', companyId).maybeSingle(),
  ])
  return {
    name: (c?.name as string | undefined) ?? '',
    address: [c?.address, [c?.postal_code, c?.city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
    phone: (s?.seller_phone as string | null | undefined) ?? null,
  }
}
export type CompanyContact = Awaited<ReturnType<typeof companyContact>>

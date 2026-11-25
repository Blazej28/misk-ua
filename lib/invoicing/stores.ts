import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Sklepy (np. „BAT”, „Castorama”): słownik faktur zakupowych, skąd był zakup.
 * Każda firma ma własną listę (bez domyślnej), edytowaną w Ustawieniach programu.
 */
export interface InvoiceStore {
  id: string
  company_id: string
  name: string
  color: string
  sort_order: number
  archived: boolean
}

export const STORE_COLUMNS = 'id, company_id, name, color, sort_order, archived_at'

export function toStore(r: Record<string, unknown>): InvoiceStore {
  return {
    id: String(r.id),
    company_id: String(r.company_id),
    name: String(r.name),
    color: String(r.color),
    sort_order: Number(r.sort_order ?? 0),
    archived: !!r.archived_at,
  }
}

export async function listStores(companyId: string): Promise<InvoiceStore[]> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('invoice_stores')
    .select(STORE_COLUMNS)
    .eq('company_id', companyId)
    .order('sort_order')
    .order('name')
  if (error) {
    // Przed uruchomieniem SQL 057 tabeli nie ma: pusta lista zamiast błędu
    if (/relation .* does not exist|Could not find the table|schema cache/i.test(error.message)) return []
    throw new Error(error.message)
  }
  return (data ?? []).map(toStore)
}

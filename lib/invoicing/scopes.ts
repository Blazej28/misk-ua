import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Zakresy (np. „Płytki”, „Malowanie”): drugi słownik faktur zakupowych obok kategorii kosztów i projektów.
 * Każda firma ma własną listę (bez domyślnej), edytowaną w Ustawieniach programu.
 */
export interface InvoiceScope {
  id: string
  company_id: string
  name: string
  color: string
  sort_order: number
  archived: boolean
}

export const SCOPE_COLUMNS = 'id, company_id, name, color, sort_order, archived_at'

export function toScope(r: Record<string, unknown>): InvoiceScope {
  return {
    id: String(r.id),
    company_id: String(r.company_id),
    name: String(r.name),
    color: String(r.color),
    sort_order: Number(r.sort_order ?? 0),
    archived: !!r.archived_at,
  }
}

export async function listScopes(companyId: string): Promise<InvoiceScope[]> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('invoice_scopes')
    .select(SCOPE_COLUMNS)
    .eq('company_id', companyId)
    .order('sort_order')
    .order('name')
  if (error) {
    // Przed uruchomieniem SQL 035 tabeli nie ma: pusta lista zamiast błędu
    if (/relation .* does not exist|Could not find the table|schema cache/i.test(error.message)) return []
    throw new Error(error.message)
  }
  return (data ?? []).map(toScope)
}

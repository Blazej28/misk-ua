import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Izolacja firm przy zapisie powiązań: identyfikator z żądania (np. produkt, faktura, kategoria) wolno zapisać
 * tylko wtedy, gdy rekord należy do tej samej firmy.
 * Tabela musi mieć kolumny `id` i `company_id`.
 */
export async function belongsToCompany(
  table: string,
  id: string | null | undefined,
  companyId: string,
): Promise<string | null> {
  if (!id || !companyId) return null
  const { data } = await createServiceRoleClient()
    .from(table)
    .select('id')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()
  return data ? id : null
}

/** Które z podanych identyfikatorów należą do firmy (jedno zapytanie). */
export async function idsOfCompany(
  table: string,
  ids: (string | null | undefined)[],
  companyId: string,
): Promise<Set<string>> {
  const list = [...new Set(ids.filter((x): x is string => typeof x === 'string' && !!x))]
  if (!list.length || !companyId) return new Set()
  const { data } = await createServiceRoleClient().from(table).select('id').in('id', list).eq('company_id', companyId)
  return new Set(((data ?? []) as { id: string }[]).map(r => String(r.id)))
}

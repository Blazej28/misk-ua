import type { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/fetch-all'

type Db = ReturnType<typeof createServiceRoleClient>

/**
 * Nazwy kontrahentów firmy – przy zapisie wiedzy „dla wszystkich firm” nazwa kontrahenta w pytaniu lub odpowiedzi
 * oznacza konkretną sprawę tej firmy. Błąd bazy = pusta lista (pozostałe kontrole działają dalej).
 */
export async function contractorNames(supabase: Db, companyId: string | null | undefined): Promise<string[]> {
  if (!companyId) return []
  // Wszystkie strony (max-rows 1000): kontrahent spoza pierwszych 1000 też musi być wykryty
  let data: { name?: string | null }[]
  try {
    data = await fetchAll<{ name?: string | null }>((from, to) =>
      supabase.from('invoice_contractors').select('id, name').eq('company_id', companyId).order('id').range(from, to),
    )
  } catch (e) {
    console.error('[si-msk] kontrahenci do filtra wiedzy:', (e as Error).message)
    return []
  }
  return data.map(r => String(r.name ?? '')).filter(n => n.length >= 3)
}

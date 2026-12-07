import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Czy baza ma już kolumnę ksef_imported_invoices.sale_date (migracja scripts/169).
 * Do czasu jej uruchomienia faktury z KSeF liczymy wg daty wystawienia, zamiast zgubić je z zestawień.
 */
let known: boolean | null = null
let checkedAt = 0

export async function ksefHasSaleDate(supabase: SupabaseClient): Promise<boolean> {
  if (known === true) return true
  if (known === false && Date.now() - checkedAt < 5 * 60_000) return false
  const { error } = await supabase.from('ksef_imported_invoices').select('sale_date').limit(1)
  known = !error
  checkedAt = Date.now()
  return known
}

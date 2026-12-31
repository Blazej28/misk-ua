import { allRows } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Paragon bez NIP nabywcy. Do końca 2025 r. był dowodem zakupu w KPiR (§ 13 ust. 4 rozporządzenia, Dz.U. 2019 poz. 2544).
 * Rozporządzenie obowiązujące od 1.01.2026 (Dz.U. 2025 poz. 1299, § 6–8) już go nie wymienia: koszt nie powstaje sam,
 * wchodzi dopiero po decyzji, w kwocie brutto, bo VAT z paragonu nie jest odliczany (art. 23 ust. 1 pkt 43 ustawy o PIT).
 */

export function receiptWaits(documentType: string | null | undefined, day: string | null | undefined): boolean {
  // W Ukrainie чек jest dowodem zakupu – nic nie czeka na fakturę
  void documentType
  void day
  return false
}

export const RECEIPT_ROW_NOTE =
  'Paragon bez faktury: od 2026 r. nie jest dowodem w KPiR. Poproś sprzedawcę o fakturę. Po przywróceniu wchodzi w kwocie brutto, bez odliczenia VAT'

export function receiptsWaitingText(n: number): string {
  return `Paragony z „Moich dokumentów”, które nie weszły do kosztów: ${n}. Od 2026 r. paragon bez NIP firmy nie jest dowodem w KPiR – poproś sprzedawcę o fakturę. Paragon z NIP do 450 грн dodaj do Zakupów: Moje dokumenty → „Dodaj do kosztów”.`
}

/** Dokumenty, które księgowa sama przywróciła do księgi (zapis bez wyłączenia) */
export async function restoredDocuments(companyId: string): Promise<Set<string>> {
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('kpir_overrides')
      .select('source_key')
      .eq('company_id', companyId)
      .eq('excluded', false)
      .like('source_key', 'doc:%'),
    { key: 'source_key' },
  )
  if (error) throw new Error(error.message)
  return new Set((data ?? []).map(o => String(o.source_key).slice(4)))
}

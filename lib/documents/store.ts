import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Jedno wejście zapisu wierszy `documents` (przegląd architektury C-06).
 *
 * Dotąd ~14 miejsc (upload, WhatsApp, e-mail, KSeF, kadry, pojazdy, leasingi, pieczątki, paczki faktur…) wstawiało
 * wiersze samo. Teraz wszystkie idą przez insertDocuments: wspólne sprawdzenie (firma, źródło), wspólne
 * przycięcie nazw pliku i jedno miejsce na dalsze kroki (rejestr plików, deduplikacja po SHA, powiadomienie
 * księgowej). Zwraca zapytanie Supabase, więc wywołujący może dalej dopisać .select().single().
 * Test tests/documents-single-store.test.ts pilnuje, że nikt nie wstawia do `documents` poza tym plikiem.
 */
export type DocumentRow = Record<string, unknown>

const NAME_MAX = 250

export function normalizeDocumentRow<T extends DocumentRow>(row: T): T {
  if (!row.company_id) throw new Error('documents: brak company_id')
  const out: Record<string, unknown> = { ...row }
  if (typeof row.file_name === 'string') out.file_name = row.file_name.slice(0, NAME_MAX)
  if (typeof row.original_file_name === 'string') out.original_file_name = row.original_file_name.slice(0, NAME_MAX)
  if (typeof row.file_sha256 === 'string') out.file_sha256 = row.file_sha256.toLowerCase()
  return out as T
}

export function insertDocuments<T extends DocumentRow>(supabase: SupabaseClient, rows: T | T[]) {
  const list = Array.isArray(rows) ? rows.map(normalizeDocumentRow) : normalizeDocumentRow(rows)
  return supabase.from('documents').insert(list as never)
}

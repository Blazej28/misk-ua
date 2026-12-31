import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Licznik transferu plików per firma i miesiąc (tabela company_file_transfer, RPC record_file_transfer).
 * Każde otwarcie pliku przez /api/files kosztuje transfer Vercel (Blob + funkcja), więc liczymy osobno:
 * - original: pełne pliki (PDF, oryginały zdjęć, „Pobierz oryginał”, inne pliki),
 * - preview: lekkie podglądy dużych zdjęć.
 * Superadmina nie liczymy (to nie zużycie firmy). Błąd zapisu nigdy nie blokuje oddania pliku.
 */
export type TransferKind = 'original' | 'preview'

export async function recordFileTransfer(
  companyId: string | null | undefined,
  kind: TransferKind,
  bytes: number,
): Promise<void> {
  if (!companyId || !(bytes > 0)) return
  try {
    const { error } = await createServiceRoleClient().rpc('record_file_transfer', {
      p_company: companyId,
      p_kind: kind,
      p_bytes: Math.round(bytes),
    })
    if (error && !/does not exist|Could not find the function|schema cache/i.test(error.message))
      console.error('[files] transfer log error:', error.message)
  } catch (e) {
    console.error('[files] transfer log error:', (e as Error).message)
  }
}

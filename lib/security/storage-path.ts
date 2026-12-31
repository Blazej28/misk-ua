import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Czy ten plik w magazynie jest już przypięty do innego wpisu (przegląd 15.12, B-12).
 * Ścieżka z przeglądarki nie może wskazać pliku innej umowy czy dokumentu – inaczej
 * usunięcie jednego wpisu usunęłoby plik drugiego.
 */
export async function storagePathInUse(
  table: string,
  column: string,
  path: string,
  exceptId?: string | null,
): Promise<boolean> {
  let q = createServiceRoleClient().from(table).select('id').eq(column, path).limit(1)
  if (exceptId) q = q.neq('id', exceptId)
  const { data } = await q
  return (data?.length ?? 0) > 0
}

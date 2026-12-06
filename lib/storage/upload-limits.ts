/**
 * Limity wysyłki plików dokumentów (wspólne dla przeglądarki i serwera).
 * Funkcja Vercel przyjmuje najwyżej ~4,5 MB w treści żądania, dlatego większy plik
 * przeglądarka wysyła najpierw prosto do Supabase Storage (magazyn „upload-staging”),
 * a do API idzie tylko ścieżka pliku.
 */
export const MAX_UPLOAD_MB = 50
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024
/** Powyżej tej wielkości plik idzie przez magazyn zamiast w treści żądania. */
export const DIRECT_UPLOAD_BYTES = 4 * 1024 * 1024
export const STAGING_BUCKET = 'upload-staging'

/** Pola formularza, którymi przeglądarka podaje plik wysłany wcześniej do magazynu. */
export const STAGED_FIELDS = { path: 'stagedPath', name: 'stagedName', type: 'stagedType' } as const

/**
 * Podgląd superadmina „jako użytkownik X” (bez zależności serwerowych: używa go też proxy.ts).
 *
 * Superadmin wybiera osobę z firmy. Serwer zapisuje wybór w ciasteczku HttpOnly
 * (`firma:użytkownik`). Dopóki ciasteczko jest ustawione:
 * - requireCompanyAccess w tej firmie liczy rolę i uprawnienia tej osoby (menu, ekrany i dane jak u niej),
 * - proxy.ts odrzuca każde żądanie zmieniające dane (POST/PUT/PATCH/DELETE) – podgląd jest tylko do odczytu.
 * Ciasteczko ustawia wyłącznie trasa /api/nimda/podglad po sprawdzeniu roli super_admin w bazie,
 * a requireCompanyAccess honoruje je tylko dla superadmina.
 */

export const PREVIEW_COOKIE = 'sk_preview_as'
/** Podgląd wygasa sam po 2 godzinach. */
export const PREVIEW_MAX_AGE_S = 2 * 60 * 60

export const PREVIEW_READ_ONLY_MESSAGE =
  'Tryb podglądu jako inny użytkownik jest tylko do odczytu. Zakończ podgląd na żółtym pasku, żeby coś zmienić.'

export interface PreviewTarget {
  companyId: string
  userId: string
}

const ID = /^[A-Za-z0-9-]{1,64}$/

export function encodePreview(t: PreviewTarget): string {
  return `${t.companyId}:${t.userId}`
}

export function parsePreview(value: string | null | undefined): PreviewTarget | null {
  if (!value) return null
  const [companyId, userId, ...rest] = value.split(':')
  if (rest.length || !companyId || !userId || !ID.test(companyId) || !ID.test(userId)) return null
  return { companyId, userId }
}

/**
 * Żądania, które w trybie podglądu nadal przechodzą, choć nie są GET:
 * sterowanie samym podglądem, wylogowanie i ślad aktywności (nie zmieniają danych firm).
 */
const ALLOWED_WRITES = [
  /^\/api\/nimda\/podglad$/,
  /^\/api\/auth\/logout$/,
  /^\/api\/activity$/,
  /^\/api\/nimda\/company-access$/,
]

/** Czy żądanie trzeba zablokować, bo trwa podgląd (tylko odczyt). */
export function previewBlocksRequest(method: string, pathname: string): boolean {
  const m = method.toUpperCase()
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false
  if (!pathname.startsWith('/api')) return false
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return !ALLOWED_WRITES.some(r => r.test(path))
}

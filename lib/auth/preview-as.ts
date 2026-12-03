/**
 * „Widok jako użytkownik” superadmina (bez zależności serwerowych).
 *
 * Superadmin wybiera osobę (użytkownika albo księgową). Serwer zapisuje wybór w ciasteczku HttpOnly
 * (`firma:użytkownik`, firma = skąd wszedł, do dziennika). Dopóki ciasteczko jest ustawione,
 * getSessionUser (lib/session.ts) zwraca tę osobę: lista firm, Panel księgowej, menu, uprawnienia
 * i dane są dokładnie jak u niej, nic więcej. Zmiany są dozwolone. Ciasteczko ustawia wyłącznie
 * trasa /api/nimda/podglad po sprawdzeniu roli super_admin w bazie, a getSessionUser honoruje je
 * tylko wtedy, gdy naprawdę zalogowany jest superadmin.
 */

export const PREVIEW_COOKIE = 'sk_preview_as'
/** Podgląd wygasa sam po 2 godzinach. */
export const PREVIEW_MAX_AGE_S = 2 * 60 * 60

export interface PreviewTarget {
  /** Firma, z której superadmin wszedł (do dziennika); '0' = bez firmy. */
  companyId: string
  userId: string
}

const ID = /^[A-Za-z0-9-]{1,64}$/

export function encodePreview(t: PreviewTarget): string {
  return `${t.companyId || '0'}:${t.userId}`
}

export function parsePreview(value: string | null | undefined): PreviewTarget | null {
  if (!value) return null
  const [companyId, userId, ...rest] = value.split(':')
  if (rest.length || !companyId || !userId || !ID.test(companyId) || !ID.test(userId)) return null
  return { companyId, userId }
}

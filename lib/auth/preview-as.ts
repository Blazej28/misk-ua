/**
 * „Widok jako użytkownik” superadmina (bez next/headers i bazy – używa go też proxy.ts).
 *
 * Superadmin wybiera osobę (użytkownika albo księgową). Serwer zapisuje wybór w ciasteczku HttpOnly
 * (`firma:użytkownik`, firma = skąd wszedł, do dziennika). Dopóki ciasteczko jest ustawione,
 * getSessionUser (lib/session.ts) zwraca tę osobę: lista firm, Panel księgowej, menu, uprawnienia
 * i dane są dokładnie jak u niej, nic więcej. Zmiany są dozwolone. Ciasteczko ustawia wyłącznie
 * trasa /api/nimda/podglad po sprawdzeniu roli super_admin w bazie, a getSessionUser honoruje je
 * tylko wtedy, gdy naprawdę zalogowany jest superadmin – ten sam, któremu je wydano (podpis HMAC).
 */

import crypto from 'crypto'
import { getSessionSecret } from '@/lib/auth/session-token'

export const PREVIEW_COOKIE = 'sk_preview_as'
/** Podgląd wygasa sam po 2 godzinach. */
export const PREVIEW_MAX_AGE_S = 2 * 60 * 60

export interface PreviewTarget {
  /** Firma, z której superadmin wszedł (do dziennika); '0' = bez firmy. */
  companyId: string
  userId: string
}

const ID = /^[A-Za-z0-9-]{1,64}$/

/**
 * ciasteczko jest podpisane (HMAC sekretem sesji) i zawiera superadmina, który je dostał,
 * oraz czas wygaśnięcia. Ręcznie ustawiona wartość (bez wpisu w dzienniku z /api/nimda/podglad) nie działa,
 * a ciasteczko innego superadmina i przeterminowane – też nie.
 */
function sign(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(`sk-preview:${payload}`).digest('base64url')
}

export function encodePreview(
  t: PreviewTarget & { by: string },
  now = Date.now(),
  secret: string = getSessionSecret(),
): string {
  const exp = Math.floor(now / 1000) + PREVIEW_MAX_AGE_S
  const payload = `${t.companyId || '0'}:${t.userId}:${t.by}:${exp}`
  return `${payload}.${sign(payload, secret)}`
}

export function parsePreview(
  value: string | null | undefined,
  opts: { by?: string; now?: number; secret?: string } = {},
): PreviewTarget | null {
  if (!value) return null
  const dot = value.lastIndexOf('.')
  if (dot < 1) return null
  const payload = value.slice(0, dot)
  const sig = value.slice(dot + 1)
  const [companyId, userId, by, expRaw, ...rest] = payload.split(':')
  if (rest.length || !companyId || !userId || !by || !ID.test(companyId) || !ID.test(userId) || !ID.test(by))
    return null
  const exp = Number(expRaw)
  if (!/^\d{1,12}$/.test(expRaw ?? '') || exp * 1000 < (opts.now ?? Date.now())) return null
  if (opts.by !== undefined && opts.by !== by) return null
  let secret: string
  try {
    secret = opts.secret ?? getSessionSecret()
  } catch {
    return null
  }
  const a = Buffer.from(sig)
  const b = Buffer.from(sign(payload, secret))
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  return { companyId, userId }
}

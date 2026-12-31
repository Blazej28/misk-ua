import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Historia logowań (tabela user_login_events, migracja 195).
 * Logowanie tworzy wiersz, jego id trafia do tokenu sesji (sid). Otwarta i widoczna aplikacja
 * co ok. 2 min odświeża last_seen_at (POST /api/auth/heartbeat), wylogowanie ustawia logged_out_at.
 * Wszystkie błędy są ignorowane – historia nigdy nie blokuje logowania.
 */

export type DeviceKind = 'phone' | 'tablet' | 'desktop'

/** Rodzaj urządzenia i przeglądarka z nagłówka User-Agent (bez IP i bez pełnego UA). */
export function parseDevice(ua: string | null | undefined): { kind: DeviceKind; browser: string } {
  const s = ua ?? ''
  const kind: DeviceKind =
    /iPad|Tablet/i.test(s) || (/Android/i.test(s) && !/Mobile/i.test(s))
      ? 'tablet'
      : /Mobi|iPhone|Android/i.test(s)
        ? 'phone'
        : 'desktop'
  const browser = /Edg\//.test(s)
    ? 'Edge'
    : /OPR\/|Opera/.test(s)
      ? 'Opera'
      : /SamsungBrowser/.test(s)
        ? 'Samsung Internet'
        : /Firefox\/|FxiOS/.test(s)
          ? 'Firefox'
          : /Chrome\/|CriOS/.test(s)
            ? 'Chrome'
            : /Safari\//.test(s)
              ? 'Safari'
              : ''
  return { kind, browser }
}

/** Zapis w bazie: „phone|Chrome”. Napis do pokazania tworzy komponent w języku wersji. */
export function deviceCode(ua: string | null | undefined): string {
  const d = parseDevice(ua)
  return `${d.kind}|${d.browser}`
}

/** Sesja uznana za trwającą, gdy nie było wylogowania, a ostatnia aktywność jest świeża. */
export const ACTIVE_WINDOW_MS = 5 * 60_000

export async function recordLogin(userId: string, userAgent: string | null): Promise<string | undefined> {
  try {
    const { data } = await createServiceRoleClient()
      .from('user_login_events')
      .insert({ user_id: userId, device: deviceCode(userAgent) })
      .select('id')
      .single()
    return (data?.id as string | undefined) ?? undefined
  } catch {
    return undefined
  }
}

export async function touchLogin(sid: string, userId: string): Promise<void> {
  try {
    await createServiceRoleClient()
      .from('user_login_events')
      .update({ last_seen_at: new Date().toISOString() })
      .eq('id', sid)
      .eq('user_id', userId)
      .is('logged_out_at', null)
  } catch {
    /* bez historii */
  }
}

export async function recordLogout(sid: string, userId: string): Promise<void> {
  try {
    const now = new Date().toISOString()
    await createServiceRoleClient()
      .from('user_login_events')
      .update({ logged_out_at: now, last_seen_at: now })
      .eq('id', sid)
      .eq('user_id', userId)
      .is('logged_out_at', null)
  } catch {
    /* bez historii */
  }
}

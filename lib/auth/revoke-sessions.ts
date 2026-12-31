import type { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { SESSION_COOKIE, signSession, type SessionPayload } from '@/lib/auth/session-token'

/**
 * Kończy wszystkie inne sesje osoby (zmiana hasła, „Wyloguj inne urządzenia”):
 * users.sessions_valid_after = teraz, więc tokeny wydane wcześniej przestają działać (lib/session.ts),
 * a otwarte wpisy w historii logowań dostają godzinę wylogowania. Bieżące urządzenie dostaje nowy token.
 * Zwraca false, gdy zapis się nie udał (np. przed migracją kolumny).
 */
export async function revokeOtherSessions(
  userId: string,
  current: SessionPayload | null,
): Promise<{ ok: boolean; token: string | null; exp: number | null }> {
  const now = Date.now()
  const db = createServiceRoleClient()
  const { error } = await db
    .from('users')
    .update({ sessions_valid_after: new Date(now).toISOString() })
    .eq('id', userId)
  if (error) {
    console.error('[auth] sessions_valid_after:', error.message)
    return { ok: false, token: null, exp: null }
  }
  let q = db
    .from('user_login_events')
    .update({ logged_out_at: new Date(now).toISOString() })
    .eq('user_id', userId)
    .is('logged_out_at', null)
  if (current?.sid) q = q.neq('id', current.sid)
  await q.then(
    () => undefined,
    () => undefined,
  )
  if (!current || current.uid !== userId) return { ok: true, token: null, exp: null }
  return { ok: true, token: signSession({ ...current, iat: now }), exp: current.exp }
}

/** Ustawia nowy token bieżącego urządzenia (po revokeOtherSessions). */
export function setRenewedSessionCookie(res: NextResponse, token: string | null, exp: number | null) {
  if (!token || !exp) return
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: Math.max(60, Math.floor((exp - Date.now()) / 1000)),
  })
}

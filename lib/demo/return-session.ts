import { cookies } from 'next/headers'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { DEMO_RETURN_COOKIE, SESSION_COOKIE, sessionNotRevoked, verifySession } from '@/lib/auth/session-token'

/** Prawdziwa sesja czekająca w trakcie demo (tylko gdy teraz trwa sesja demo). */
export async function pendingRealSession() {
  const store = await cookies()
  const now = verifySession(store.get(SESSION_COOKIE)?.value)
  const token = store.get(DEMO_RETURN_COOKIE)?.value
  const back = verifySession(token)
  if (!now?.demo || !back || back.demo || !token) return null
  // Sesja czekająca na powrót też przestaje działać po zmianie hasła / „Wyloguj inne urządzenia”
  const { data } = await createServiceRoleClient().from('users').select('*').eq('id', back.uid).maybeSingle()
  if (!data || !sessionNotRevoked(back, (data as { sessions_valid_after?: string | null }).sessions_valid_after))
    return null
  return { token, back, superAdmin: (data as { role?: string }).role === 'super_admin' }
}

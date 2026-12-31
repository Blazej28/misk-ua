import { createClient } from '@supabase/supabase-js'
import { piiFetch } from '@/lib/security/pii-at-rest'
import { SERVER_AUTH } from '@/lib/supabase/server-auth'

/**
 * Klient bazy dla zapisów w księgach. Dokłada nagłówki x-misk-user / x-misk-action, które wyzwalacz
 * gl_audit_capture() (migracja 184) zapisuje w historii zmian ksiąg (gl_audit_log): kto i jaką akcją.
 */
export function glClient(userId: string, action: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  return createClient(url, key, {
    auth: SERVER_AUTH,
    global: {
      fetch: (input, init) => piiFetch(input, init),
      headers: { 'x-misk-user': userId.slice(0, 80), 'x-misk-action': action.replace(/[^\w:.-]/g, '').slice(0, 60) },
    },
  })
}

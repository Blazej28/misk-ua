import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { SERVER_AUTH } from '@/lib/supabase/server-auth'

/**
 * Baza wiedzy MiSK PL: kompendium przepisów w osobnym projekcie Supabase („misk-pl-wiedza”, schemat
 * db/wiedza/001-kompendium.sql), oddzielnie od bazy klientów – ustawy to dane publiczne, w razie awarii
 * wczytywane od nowa, więc nie obciążają kopii i redundancji danych firm.
 * Zmienne: KOMPENDIUM_SUPABASE_URL + KOMPENDIUM_SUPABASE_SECRET_KEY (wymagane). Stare tabele w bazie
 * klientów (scripts/399, 401) usunęła migracja 415 – bez tych zmiennych kompendium jest niedostępne.
 */
export function knowledgeDbConfigured(): boolean {
  return !!(process.env.KOMPENDIUM_SUPABASE_URL && process.env.KOMPENDIUM_SUPABASE_SECRET_KEY)
}

export function knowledgeClient(): SupabaseClient {
  const url = process.env.KOMPENDIUM_SUPABASE_URL
  const key = process.env.KOMPENDIUM_SUPABASE_SECRET_KEY
  if (!url || !key) return createServiceRoleClient()
  return createClient(url, key, { auth: SERVER_AUTH })
}

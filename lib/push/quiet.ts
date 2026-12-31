import type { SupabaseClient } from '@supabase/supabase-js'
import { APP_TIME_ZONE } from '@/lib/country'

/**
 * Tryb spokojny powiadomień: osoba dostaje push tylko o pilnych sprawach (terminy, podpisy, zatwierdzenia,
 * bezpieczeństwo, własne przypomnienia, poranny brief). Pozostałe powiadomienia czekają w aplikacji
 * (dzwonek, Wiadomości) – nic nie ginie, tylko telefon nie dzwoni co chwilę.
 * Zapis: miska_user_prefs.quiet_mode (migracja 432).
 */

/**
 * Cisza nocna: od 21:00 do 7:00 (czas kraju) automatyczne powiadomienia (nowe dokumenty, KSeF, wyciągi…)
 * nie idą na telefon – czekają w dzwonku, a o 7:00 przychodzi jedno zbiorcze „Nowe w nocy”.
 * Chrome na Androidzie oznacza jako „Możliwy spam” strony, które budzą w nocy seriami automatycznych dymków.
 * Pilne sprawy i wiadomości pisane przez ludzi (Wiadomości) idą zawsze.
 */
export const NIGHT_FROM_HOUR = 21
export const NIGHT_TO_HOUR = 7

/** Godzina (0–23) w strefie czasowej kraju. */
export function localHour(at: Date, timeZone: string = APP_TIME_ZONE): number {
  const h = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', hour: '2-digit' }).format(at)
  return Number(h) % 24
}

export function isNightHours(at: Date = new Date(), timeZone: string = APP_TIME_ZONE): boolean {
  const h = localHour(at, timeZone)
  return h >= NIGHT_FROM_HOUR || h < NIGHT_TO_HOUR
}

/**
 * Czy wysłać push: pilne – zawsze; wiadomość od człowieka – gdy nie ma trybu spokojnego;
 * automatyczne – gdy nie ma trybu spokojnego i nie jest noc.
 */
export function shouldSendPush(o: { quiet: boolean; urgent?: boolean; direct?: boolean; night?: boolean }): boolean {
  if (o.urgent === true) return true
  if (o.quiet) return false
  return o.direct === true || !o.night
}

/** Czy osoba ma włączony tryb spokojny. Błąd odczytu (np. przed migracją) = zwykły tryb, żeby nie zgubić powiadomień. */
export async function isQuietMode(db: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await db.from('miska_user_prefs').select('quiet_mode').eq('user_id', userId).maybeSingle()
  if (error) return false
  return data?.quiet_mode === true
}

export async function setQuietMode(db: SupabaseClient, userId: string, quiet: boolean): Promise<void> {
  const { error } = await db
    .from('miska_user_prefs')
    .upsert({ user_id: userId, quiet_mode: quiet, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
  if (error) throw new Error(error.message)
}

import { APP_TIME_ZONE } from '@/lib/country'

/** Dzień w czasie polskim (RRRR-MM-DD). */
export const warsawDay = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: APP_TIME_ZONE })

/**
 * Firmy, których dziś (czas polski) jeszcze nie pobierano automatycznie.
 * Kolejność zostaje taka, jak w danych wejściowych (najdłużej czekające pierwsze).
 */
export function pendingToday<T extends { last_auto_sync_at: string | null }>(rows: T[], now: Date): T[] {
  const today = warsawDay(now)
  return rows.filter(r => !r.last_auto_sync_at || warsawDay(new Date(r.last_auto_sync_at)) !== today)
}

/**
 * Czy wywołać kolejną partię: zostały firmy, ta partia coś obsłużyła (żeby nie kręcić się w kółko)
 * i nie przekroczono limitu partii na dobę.
 */
export function shouldContinue(opts: { left: number; processed: number; hop: number; maxHops: number }): boolean {
  return opts.left > 0 && opts.processed > 0 && opts.hop + 1 < opts.maxHops
}

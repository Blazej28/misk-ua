import { APP_TIME_ZONE } from '@/lib/country'
import type { InsurancePolicyStatus } from '@/lib/types'

/** Daty i status polisy – bez bazy, wspólne dla API, crona i ekranów. */

export const EXPIRING_SOON_DAYS = 30

/** Dzisiejsza data w Polsce (YYYY-MM-DD). */
export function todayInPoland(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export function daysUntil(endDate: string, today: string): number {
  return Math.round((Date.parse(endDate + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86_400_000)
}

/** Status z daty końca: ostatni dzień ochrony jest jeszcze ważny, „Wygasła” dopiero od następnego dnia w Polsce. */
export function policyStatus(stored: string, endDate: string, today = todayInPoland()): InsurancePolicyStatus {
  if (stored === 'cancelled') return 'cancelled'
  const days = daysUntil(endDate, today)
  if (days < 0) return 'expired'
  return days <= EXPIRING_SOON_DAYS ? 'expiring_soon' : 'active'
}

/** Miesiąc RRRR-MM → pierwszy dzień i pierwszy dzień następnego miesiąca (null = zły zapis). */
export function monthRange(month: string): { from: string; next: string } | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month)
  if (!m) return null
  const [year, mon] = [Number(m[1]), Number(m[2])]
  const next =
    mon === 12 ? `${String(year + 1).padStart(4, '0')}-01-01` : `${m[1]}-${String(mon + 1).padStart(2, '0')}-01`
  return { from: `${month}-01`, next }
}

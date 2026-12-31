import { APP_TIME_ZONE } from '@/lib/country'

/** Dzisiejsza data w strefie kraju wersji (RRRR-MM-DD). Bez importów serwera – można używać w komponentach. */
export const POSTING_TZ = APP_TIME_ZONE
export const todayInPoland = () => new Date().toLocaleDateString('sv-SE', { timeZone: POSTING_TZ })

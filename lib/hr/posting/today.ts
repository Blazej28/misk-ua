/** Dzisiejsza data w strefie kraju wersji (RRRR-MM-DD). Bez importów serwera – można używać w komponentach. */
export const POSTING_TZ = 'Europe/Kyiv'
export const todayInPoland = () => new Date().toLocaleDateString('sv-SE', { timeZone: POSTING_TZ })

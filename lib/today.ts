import { APP_TIME_ZONE } from '@/lib/country'

const DAY = new Intl.DateTimeFormat('sv-SE', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/**
 * Dzisiejsza data w kraju wersji, RRRR-MM-DD. Nie używaj do tego `new Date().toISOString().slice(0, 10)`: to dzień
 * w UTC, więc między północą a 1:00 (latem 2:00) program podpowiadałby wczoraj (pilnuje tests/dzisiaj-w-kraju.test.ts).
 */
export const todayInCountry = (now: Date = new Date()): string => DAY.format(now)

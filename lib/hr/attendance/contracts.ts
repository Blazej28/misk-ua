import { APP_TIME_ZONE } from '@/lib/country'
import { CONTRACT_REMINDER_DAYS } from './reminder-days'

interface WithContract {
  id: string
  active: boolean
  contract_end: string | null
}

const todayPl = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

/** Aktywne osoby, którym umowa kończy się w ciągu 30 dni (albo wygasła w ostatnich 14 dniach). */
export function endingContracts<T extends WithContract>(workers: T[], today = todayPl()) {
  const t = Date.parse(today + 'T12:00:00Z')
  return workers
    .filter(w => w.active && w.contract_end)
    .map(w => ({ worker: w, days: Math.round((Date.parse(w.contract_end! + 'T12:00:00Z') - t) / 86_400_000) }))
    .filter(x => x.days <= CONTRACT_REMINDER_DAYS.month && x.days >= -14)
    .sort((a, b) => a.days - b.days)
}

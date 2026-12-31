import { nextWorkingDay } from '@/lib/tax/deadlines'

/**
 * Termin wysłania do KSeF faktury wystawionej poza KSeF (tryb offline): najpóźniej następnego dnia roboczego
 * po dacie wystawienia. Dotyczy wystawionych faktur z aplikacji, których KSeF jeszcze nie przyjął.
 */
const WAITING = ['not_sent', 'error', 'rejected', 'offline', 'ready_to_send']

const addDay = (d: string) => new Date(new Date(d + 'T12:00:00Z').getTime() + 86400000).toISOString().slice(0, 10)

export function ksefSendDeadline(issueDate: string): string {
  return nextWorkingDay(addDay(issueDate.slice(0, 10)))
}

export interface KsefDeadlineRow {
  source?: string | null
  status: string
  kind: string
  ksef_status: string
  issue_date: string | null
  /** Faktura w procedurze OSS — poza KSeF, bez terminu wysyłki */
  oss_country?: string | null
}

export interface KsefDeadlineInfo {
  deadline: string
  /** Dni do terminu (0 = dziś, ujemne = po terminie) */
  daysLeft: number
  overdue: boolean
}

export function ksefDeadlineInfo(row: KsefDeadlineRow, todayIso: string): KsefDeadlineInfo | null {
  if (
    (row.source ?? 'app') !== 'app' ||
    row.status !== 'issued' ||
    row.kind === 'PRO' ||
    !row.issue_date ||
    row.oss_country
  )
    return null
  if (!WAITING.includes(row.ksef_status)) return null
  const deadline = ksefSendDeadline(row.issue_date)
  const daysLeft = Math.round((Date.parse(deadline + 'T12:00:00Z') - Date.parse(todayIso + 'T12:00:00Z')) / 86400000)
  return { deadline, daysLeft, overdue: daysLeft < 0 }
}

export const shortDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`

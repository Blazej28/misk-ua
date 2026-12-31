import { formatMinutes, parseDuration } from './time-core'

/** Zatwierdzanie godzin z licznika do faktury – czyste funkcje (testy: tests/czas-do-faktury.test.ts). */

export interface TimeApproval {
  company_id: string
  month: string
  /** Minuty zatwierdzone do faktury; 0 = świadomie nie fakturujemy. */
  minutes: number
  /** Stan licznika w chwili zatwierdzenia. */
  tracked_minutes: number
  approved_at: string
}

/** O tyle minut licznik może urosnąć po zatwierdzeniu (np. czas dosłany po przerwie w sieci), zanim trzeba zatwierdzić ponownie. */
export const APPROVAL_SLACK_MINUTES = 5
/** Najdłuższy miesiąc: 31 dób. */
const MAX_MONTH_MINUTES = 31 * 24 * 60

/** Czas wpisany w oknie zatwierdzenia: jak przy wpisie ręcznym, ale do sumy miesiąca i z dozwolonym zerem. */
export function parseApproval(input: unknown): number | null {
  const s = String(input ?? '').trim()
  return /^0+(:0+)?( ?(min|h))?$/.test(s) ? 0 : parseDuration(s, MAX_MONTH_MINUTES)
}

/** Czy licznik ma czas, którego nikt nie zatwierdził: brak zatwierdzenia albo licznik po nim urósł. */
export function needsApproval(
  trackedMinutes: number,
  approval?: Pick<TimeApproval, 'tracked_minutes'> | null,
): boolean {
  const tracked = Math.round(trackedMinutes)
  return approval ? tracked - approval.tracked_minutes >= APPROVAL_SLACK_MINUTES : tracked > 0
}

export interface PendingTime {
  month: string
  minutes: number
}

/** Miesiące rozliczenia z niezatwierdzonym czasem z licznika. */
export function pendingTime(
  months: string[],
  autoByMonth: Record<string, number>,
  approvals: TimeApproval[],
): PendingTime[] {
  return months
    .map(month => ({ month, minutes: Math.round((autoByMonth[month] ?? 0) / 60) }))
    .filter(p =>
      needsApproval(
        p.minutes,
        approvals.find(a => a.month === p.month),
      ),
    )
}

/** Powód, dla którego faktura cykliczna z pozycją „Czas w programie” czeka. */
export const pendingTimeText = (pending: PendingTime[], label: (month: string) => string) =>
  `Czas w programie czeka na zatwierdzenie: ${pending.map(p => `${label(p.month)} (${formatMinutes(p.minutes)})`).join(', ')}. ` +
  'Zatwierdź go w Czas pracy i rentowność → „Rentowność klientów” (0, jeśli nie fakturujesz) – faktura powstanie przy następnym przebiegu.'

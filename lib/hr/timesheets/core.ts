import { z } from 'zod'
import type { MonthRow } from '@/lib/hr/attendance/rows'

/**
 * Listy godzin od brygadzistów (bez zależności serwerowych – używane w API i na ekranie).
 *
 * Przepływ: brygadzista wpisuje godziny swojej grupy (szkic) → „Zatwierdź i wyślij do Kadr” (potwierdzenie zgodności,
 * imię i nazwisko, czas) → Kadry „Przyjmij” (godziny trafiają do attendance_months jako dzień po dniu, tryb „exact”)
 * albo „Zwróć do poprawki” (z uwagą). Każdy krok zapisuje się w historii (hr_timesheet_events).
 */

export const TIMESHEET_STATUSES = ['draft', 'submitted', 'accepted', 'returned'] as const
export type TimesheetStatus = (typeof TIMESHEET_STATUSES)[number]

/** Stany, w których brygadzista może jeszcze zmieniać godziny. */
export const EDITABLE: TimesheetStatus[] = ['draft', 'returned']

export const periodRe = /^\d{4}-(0[1-9]|1[0-2])$/

export const timesheetRowSchema = z.object({
  worker_id: z.string().uuid(),
  /** Godziny dzień po dniu: indeks 0 = 1. dzień miesiąca. */
  hours: z.array(z.coerce.number().min(0).max(24)).max(31),
})
export type TimesheetRow = z.infer<typeof timesheetRowSchema>

export const saveSchema = z.object({
  company_id: z.string().min(1),
  group_id: z.string().uuid(),
  period: z.string().regex(periodRe),
  rows: z.array(timesheetRowSchema).max(300),
  note: z.string().max(1000).nullable().optional(),
})

export const groupSchema = z.object({
  company_id: z.string().min(1),
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  leader_user_ids: z.array(z.string().min(1)).max(20),
  worker_ids: z.array(z.string().uuid()).max(300),
  active: z.boolean().default(true),
})

export const actionSchema = z.object({
  action: z.enum(['submit', 'withdraw', 'accept', 'return']),
  confirm: z.boolean().optional(),
  name: z.string().trim().max(120).optional(),
  note: z.string().trim().max(1000).optional(),
})

export interface WorkGroup {
  id: string
  company_id: string
  name: string
  leader_user_ids: string[]
  worker_ids: string[]
  active: boolean
}

export interface Timesheet {
  id: string
  company_id: string
  group_id: string
  period: string
  status: TimesheetStatus
  rows: TimesheetRow[]
  note: string | null
  submitted_by: string | null
  submitted_name: string | null
  submitted_at: string | null
  accepted_by: string | null
  accepted_name: string | null
  accepted_at: string | null
  return_note: string | null
  updated_at: string
}

export interface TimesheetEvent {
  id: string
  action: string
  user_name: string | null
  note: string | null
  created_at: string
}

export const round2 = (n: number) => Math.round(n * 100) / 100

export const rowTotal = (r: Pick<TimesheetRow, 'hours'>) => round2(r.hours.reduce((s, h) => s + (Number(h) || 0), 0))

export const sheetTotal = (rows: Pick<TimesheetRow, 'hours'>[]) => round2(rows.reduce((s, r) => s + rowTotal(r), 0))

export function daysOf(period: string): number {
  const [y, m] = period.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** Dzień tygodnia (0 = niedziela) dla dnia miesiąca. */
export function weekdayOf(period: string, day: number): number {
  const [y, m] = period.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day)).getUTCDay()
}

/** Przycina wiersze do liczby dni miesiąca i zaokrągla godziny do 0,25 h. */
export function normalizeRows(period: string, rows: TimesheetRow[]): TimesheetRow[] {
  const n = daysOf(period)
  return rows.map(r => ({
    worker_id: r.worker_id,
    hours: Array.from({ length: n }, (_, i) => Math.round((Number(r.hours[i]) || 0) * 4) / 4),
  }))
}

/**
 * Wiersze List obecności z przyjętej listy godzin: osoby z godzinami dostają tryb „exact” (dzień po dniu),
 * wiersze innych osób w miesiącu zostają bez zmian. Osoba z wpisanym już wierszem dostaje godziny z listy.
 */
export function mergeIntoMonth(existing: MonthRow[], rows: TimesheetRow[]): MonthRow[] {
  const incoming = rows.filter(r => rowTotal(r) > 0)
  const ids = new Set(incoming.map(r => r.worker_id))
  const kept = existing.filter(r => !ids.has(r.worker_id))
  const added: MonthRow[] = incoming.map(r => {
    const prev = existing.find(x => x.worker_id === r.worker_id)
    return {
      worker_id: r.worker_id,
      hours: rowTotal(r),
      mode: 'exact',
      absences: prev?.absences ?? '',
      start_time: prev?.start_time ?? '08:00',
      max_daily: prev?.max_daily ?? 8,
      days: r.hours.map((h, i) => ({ day: i + 1, hours: h })).filter(d => d.hours > 0),
    }
  })
  return [...kept, ...added]
}

/** Czy osoba może wykonać krok listy (leader = brygadzista tej grupy, hr = Kadry). */
export function canDo(
  action: 'save' | 'submit' | 'withdraw' | 'accept' | 'return',
  status: TimesheetStatus | null,
  who: { leader: boolean; hr: boolean },
): boolean {
  const s = status ?? 'draft'
  switch (action) {
    case 'save':
    case 'submit':
      return (who.leader || who.hr) && EDITABLE.includes(s)
    case 'withdraw':
      return (who.leader || who.hr) && s === 'submitted'
    case 'accept':
    case 'return':
      return who.hr && s === 'submitted'
  }
}

import { buildSchedule, parseAbsences } from './schedule'
import { computeBill, computeTaskOrderBill } from './bill'
import type { MonthRow } from './rows'
import type { Worker } from './types'

export const RANDOM_MIN_DAILY = 2
export const RANDOM_MAX_DAILY = 10

/** Limit dzienny wiersza: w układzie losowym 10 h, w pozostałych to, co zapisano (domyślnie 8 h). */
export const dailyLimit = (r: Pick<MonthRow, 'mode' | 'max_daily' | 'days'>) =>
  r.mode === 'random'
    ? RANDOM_MAX_DAILY
    : r.mode === 'exact'
      ? Math.max(r.max_daily, Math.ceil(Math.max(0, ...(r.days ?? []).map(d => Number(d.hours) || 0))))
      : r.max_daily

/** Lista obecności i rachunek jednej osoby za miesiąc (wspólne dla ekranu i wydruku). */
export function computeRow(period: string, r: MonthRow, w: Worker, payDate: string) {
  // umowa o dzieło: kwota zamiast godzin, bez listy obecności
  if (w.contract_type === 'task_order') {
    const schedule = buildSchedule({
      period,
      hours: 0,
      mode: 'even',
      maxDaily: 8,
      minDaily: RANDOM_MIN_DAILY,
      seed: w.id,
      startTime: r.start_time,
      absences: [],
    })
    return { schedule, bill: computeTaskOrderBill({ amount: r.amount ?? 0, pit2: w.pit2 }) }
  }
  const schedule = buildSchedule({
    period,
    hours: r.hours,
    mode: r.mode,
    maxDaily: dailyLimit(r),
    minDaily: RANDOM_MIN_DAILY,
    seed: w.id,
    startTime: r.start_time,
    absences: parseAbsences(r.absences),
    contractStart: w.contract_start,
    contractEnd: w.contract_end,
    exactDays: r.mode === 'exact' ? (r.days ?? []) : undefined,
  })
  const bill = computeBill({
    hours: schedule.total,
    rate: Number(w.hourly_rate),
    birthDate: w.birth_date,
    payDate,
    pit2: w.pit2,
    sickness: w.sickness_insurance,
    student: w.student,
  })
  return { schedule, bill }
}

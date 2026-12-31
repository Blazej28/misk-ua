import { daysBetween } from './engine'

/**
 * Przypomnienia o terminach obowiązków (bez bazy – testy). Progi przed terminem: 30, 14, 7, 3, 1 i 0 dni.
 * Po terminie eskalacja: 1, 3 i 7 dni po terminie, dalej co 7 dni – od 1. dnia po terminie także do księgowej.
 *
 * W danym dniu wychodzi najwyżej JEDNO przypomnienie na obowiązek: dla najbliższego progu, którego jeszcze
 * nie wysłano. Obowiązek dodany 5 dni przed terminem dostaje od razu próg „7 dni”, bez zaległych 30 i 14.
 */

export const BEFORE_STEPS = [30, 14, 7, 3, 1, 0] as const
export const OVERDUE_STEPS = [1, 3, 7] as const
const OVERDUE_EVERY = 7

/** Statusy, przy których przypominamy (zgłoszone jako zrobione, z dowodem, potwierdzone i nie dotyczy – nie). */
export const ALERT_STATUSES = ['todo', 'needs_review'] as const

export interface AlertStep {
  /** klucz progu, unikalny na obowiązek: d30…d0 przed terminem, o1, o3, o7, o14… po terminie */
  key: string
  daysLeft: number
  overdue: boolean
  /** eskalacja do księgowej */
  escalate: boolean
  /** pilne (WhatsApp): 3 dni i mniej przed terminem oraz po terminie */
  urgent: boolean
}

/** Próg, który obowiązuje dziś (albo null, gdy do terminu jest więcej niż 30 dni). */
export function currentStep(dueDate: string, today: string): AlertStep | null {
  const left = daysBetween(today, dueDate)
  if (left > BEFORE_STEPS[0]) return null
  if (left >= 0) {
    // najmniejszy próg ≥ liczba dni do terminu
    let step: number = BEFORE_STEPS[0]
    for (const s of BEFORE_STEPS) if (s >= left) step = s
    return { key: `d${step}`, daysLeft: left, overdue: false, escalate: false, urgent: step <= 3 }
  }
  const late = -left
  let step: number = OVERDUE_STEPS[0]
  for (const s of OVERDUE_STEPS) if (late >= s) step = s
  const last = OVERDUE_STEPS[OVERDUE_STEPS.length - 1]
  if (late >= last + OVERDUE_EVERY) step = last + Math.floor((late - last) / OVERDUE_EVERY) * OVERDUE_EVERY
  return { key: `o${step}`, daysLeft: left, overdue: true, escalate: true, urgent: true }
}

/** Przypomnienie do wysłania dziś: próg obowiązuje i nie był jeszcze wysłany. */
export function alertDue(
  ob: { due_date: string | null; status: string },
  today: string,
  sentKeys: ReadonlySet<string>,
): AlertStep | null {
  if (!ob.due_date || !(ALERT_STATUSES as readonly string[]).includes(ob.status)) return null
  const step = currentStep(ob.due_date, today)
  return step && !sentKeys.has(step.key) ? step : null
}

export function whenText(daysLeft: number): string {
  if (daysLeft === 0) return 'termin mija dziś'
  if (daysLeft === 1) return 'termin mija jutro'
  if (daysLeft > 1) return `zostało ${daysLeft} dni`
  return daysLeft === -1 ? '1 dzień po terminie' : `${-daysLeft} dni po terminie`
}

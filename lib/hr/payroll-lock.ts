/** Statusy listy płac, przy których lista jest zamknięta: wpisów, kwot i dat nie da się zmienić bez cofnięcia zatwierdzenia. */
export const PAYROLL_LOCKED_STATUSES = ['approved_by_accountant', 'paid', 'booked', 'archived'] as const

export const isPayrollLocked = (status: string | null | undefined): boolean =>
  (PAYROLL_LOCKED_STATUSES as readonly string[]).includes(String(status ?? ''))

export const PAYROLL_LOCKED_ERROR = 'Lista płac jest zatwierdzona albo wypłacona – najpierw cofnij zatwierdzenie'

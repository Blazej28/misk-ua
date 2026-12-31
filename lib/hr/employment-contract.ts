import { APP_LOCALE } from '@/lib/country'
import { pitParams } from '@/lib/pit/params'
import { trialTooLong, type ContractData, type EmploymentKind } from '@/lib/hr/contracts/templates'
import { round2 } from '@/lib/utils'
import type { EmploymentContractInput } from '@/lib/hr/employment-contract-schema'

export type { EmploymentContractInput }

/**
 * Umowa o pracę w Kadrach (tabela employment_contracts): warunki z art. 29 § 1 Kodeksu pracy
 * – strony, rodzaj umowy, data zawarcia, rodzaj pracy (stanowisko), miejsce pracy, wynagrodzenie
 * ze składnikami, wymiar czasu pracy i termin rozpoczęcia pracy. Z tej umowy lista płac bierze
 * wynagrodzenie zasadnicze (salary_gross, salary_type, hours_per_week).
 */

export const WORK_TIME_OPTIONS = ['1/1', '7/8', '4/5', '3/4', '1/2', '1/4'] as const

/** „3/4” → 0,75; nieprawidłowy zapis → null. */
export function workTimeFraction(v: string | null | undefined): number | null {
  const m = (v ?? '').trim().match(/^(\d{1,2})\s*\/\s*(\d{1,2})$/)
  if (!m) return null
  const a = Number(m[1])
  const b = Number(m[2])
  if (!a || !b || a > b) return null
  return a / b
}

/** Godziny tygodniowo z wymiaru etatu (pełny etat = 40 h). */
export const hoursPerWeek = (workTime: string | null | undefined) => round2((workTimeFraction(workTime) ?? 1) * 40)

/** „1/1” → „pełny etat (1/1)”, „1/2” → „1/2 etatu”. */
export function workTimeLabel(v: string | null | undefined) {
  const s = (v ?? '').replace(/\s+/g, '')
  if (!s || s === '1/1') return 'pełny etat (1/1)'
  return `${s} etatu`
}

/** Etat z godzin tygodniowo (stare umowy bez pola work_time). */
export function workTimeFromHours(h: number | null | undefined) {
  const n = Number(h)
  if (!n || n >= 40) return '1/1'
  const known = WORK_TIME_OPTIONS.find(o => Math.abs((workTimeFraction(o) ?? 0) * 40 - n) < 0.01)
  return known ?? `${Math.round(n)}/40`
}

/** Sprawdza zależności między polami; zwraca komunikat błędu albo null. */
export function employmentContractError(v: EmploymentContractInput): string | null {
  if (v.contract_date > v.start_date) return 'Umowę zawiera się najpóźniej w dniu rozpoczęcia pracy'
  if (v.employment_kind === 'indefinite') return null
  if (!v.end_date) return 'Wpisz, do kiedy obowiązuje umowa'
  if (v.end_date < v.start_date) return 'Koniec umowy jest przed jej początkiem'
  if (v.employment_kind === 'trial' && trialTooLong(v.start_date, v.end_date))
    return 'Okres próbny może trwać najwyżej 3 miesiące'
  return null
}

/** Ostrzeżenie (nie blokuje zapisu): wynagrodzenie niższe niż minimalne w roku rozpoczęcia pracy. */
export function minimumWageWarning(
  v: Pick<EmploymentContractInput, 'salary_type' | 'salary_gross' | 'work_time' | 'start_date'>,
): string | null {
  const year = Number(v.start_date.slice(0, 4)) || new Date().getFullYear()
  const fte = workTimeFraction(v.work_time) ?? 1
  const min = pitParams(year).minWage
  const pl = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (v.salary_type === 'monthly') {
    const floor = round2(min * fte)
    return v.salary_gross < floor
      ? `Wynagrodzenie jest niższe niż minimalne (${pl(floor)} грн przy tym etacie w ${year} r.)`
      : null
  }
  return null
}

/** Wiersz do zapisu w employment_contracts. */
export function employmentContractRow(v: EmploymentContractInput) {
  const end = v.employment_kind === 'indefinite' ? null : (v.end_date ?? null)
  return {
    company_id: v.company_id,
    employee_id: v.employee_id,
    contract_type: 'employment_contract',
    contract_number: v.contract_number,
    employment_kind: v.employment_kind,
    contract_date: v.contract_date,
    sign_place: v.sign_place || null,
    start_date: v.start_date,
    end_date: end,
    is_permanent: v.employment_kind === 'indefinite',
    position: v.position,
    work_location: v.work_location || null,
    work_time: v.work_time.replace(/\s+/g, ''),
    hours_per_week: hoursPerWeek(v.work_time),
    salary_type: v.salary_type,
    salary_gross: round2(v.salary_gross),
    salary_currency: 'UAH',
    other_pay: v.other_pay || null,
    payment_method: v.payment_method,
    representative: v.representative || null,
    notes: v.notes || null,
  }
}

type Row = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** Adres pracownika w jednej linii: „ul. X 1, 00-000 Miasto”. */
export function employeeAddress(e: Row) {
  return [str(e.street_address), [str(e.postal_code), str(e.city)].filter(Boolean).join(' ')].filter(Boolean).join(', ')
}

/** Dane do wydruku umowy z szablonu (pola {{…}} z lib/hr/contracts/templates.ts). */
export function employmentContractData(
  c: Row,
  e: Row,
  company: { name: string; address: string; nip: string | null; regon?: string | null },
): ContractData {
  const kind = (str(c.employment_kind) || (c.end_date ? 'fixed' : 'indefinite')) as EmploymentKind
  return {
    kind: 'employment_contract',
    number: str(c.contract_number),
    contract_date: str(c.contract_date) || str(c.start_date),
    place: str(c.sign_place),
    company: { ...company, representative: str(c.representative) },
    worker: {
      first_name: str(e.first_name),
      last_name: str(e.last_name),
      address: employeeAddress(e) || null,
      pesel: str(e.pesel) || null,
    },
    start: str(c.start_date).slice(0, 10),
    end: kind === 'indefinite' ? null : str(c.end_date).slice(0, 10) || null,
    payment: c.payment_method === 'cash' ? 'cash' : 'transfer',
    employment_kind: kind,
    position: str(c.position),
    work_time: workTimeLabel(str(c.work_time) || workTimeFromHours(Number(c.hours_per_week))),
    hours_per_week: Number(c.hours_per_week) > 0 ? Number(c.hours_per_week) : hoursPerWeek(str(c.work_time)),
    workplace: str(c.work_location),
    salary: Number(c.salary_gross) || null,
    salary_type: c.salary_type === 'hourly' ? 'hourly' : 'monthly',
    other_pay: str(c.other_pay),
  }
}

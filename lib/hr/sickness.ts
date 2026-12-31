/**
 * Zwolnienia lekarskie (L4): podział na wynagrodzenie chorobowe płatnika (art. 92 KP, kod RSA 331)
 * i zasiłek chorobowy (313) albo wypadkowy (314), stawka i kwota od podstawy wymiaru.
 *
 * Uproszczenia (zaznaczane w aplikacji): podstawa to średnie wynagrodzenie z 12 miesięcy przed miesiącem choroby
 * pomniejszone o składki pracownika 13,71%; nie liczymy okresu wyczekiwania ani uzupełnienia podstawy.
 */

import { round2 } from '@/lib/utils'

export type SickCause = 'standard' | 'hospital' | 'pregnancy' | 'commute_accident' | 'work_accident' | 'donor'

export const SICK_CAUSES: { value: SickCause; label: string; rate: number }[] = [
  { value: 'standard', label: 'Choroba (80%)', rate: 80 },
  { value: 'hospital', label: 'Pobyt w szpitalu (70%)', rate: 70 },
  { value: 'pregnancy', label: 'Choroba w czasie ciąży – kod B (100%)', rate: 100 },
  { value: 'commute_accident', label: 'Wypadek w drodze do lub z pracy (100%)', rate: 100 },
  { value: 'work_accident', label: 'Wypadek przy pracy lub choroba zawodowa – zasiłek od 1. dnia (100%)', rate: 100 },
  { value: 'donor', label: 'Badania dawcy lub pobranie narządów (100%)', rate: 100 },
]

/** Kody świadczeń i przerw w raporcie ZUS RSA obsługiwane w aplikacji. */
export const RSA_CODES: Record<string, string> = {
  '331': 'wynagrodzenie chorobowe (płaci pracodawca)',
  '313': 'zasiłek chorobowy',
  '314': 'zasiłek chorobowy z ubezpieczenia wypadkowego',
  '311': 'zasiłek macierzyński (urlop macierzyński)',
  '319': 'zasiłek macierzyński za urlop rodzicielski',
  '327': 'zasiłek macierzyński za urlop ojcowski',
  '312': 'zasiłek opiekuńczy',
  '111': 'urlop bezpłatny',
  '121': 'urlop wychowawczy',
  '151': 'nieobecność usprawiedliwiona bez wynagrodzenia i zasiłku',
  '152': 'nieobecność nieusprawiedliwiona',
}

/** Kody literowe z zaświadczenia lekarskiego. */
export const ZLA_LETTERS: Record<string, string> = {
  A: 'ta sama choroba po przerwie do 60 dni',
  B: 'niezdolność w czasie ciąży',
  C: 'nadużycie alkoholu – za pierwsze 5 dni nie przysługuje wynagrodzenie ani zasiłek',
  D: 'gruźlica',
  E: 'choroba zakaźna',
}

/** składki społeczne pracownika odliczane od podstawy: 9,76 + 1,5 + 2,45 */
export const EMPLOYEE_SOCIAL_RATE = 0.1371

const DAY = 86400000
const toDate = (s: string) => new Date(`${s}T00:00:00Z`)
const fmt = (d: Date) => d.toISOString().slice(0, 10)
export const addDays = (s: string, n: number) => fmt(new Date(toDate(s).getTime() + n * DAY))
export const daysBetween = (from: string, to: string) =>
  Math.round((toDate(to).getTime() - toDate(from).getTime()) / DAY) + 1

/** Data urodzenia z PESEL (RRRR-MM-DD) albo null. */
export function birthFromPesel(pesel: string | null | undefined): string | null {
  const p = (pesel ?? '').replace(/\D/g, '')
  if (p.length !== 11) return null
  let mm = Number(p.slice(2, 4))
  let century = 1900
  if (mm > 80) ((century = 1800), (mm -= 80))
  else if (mm > 60) ((century = 2200), (mm -= 60))
  else if (mm > 40) ((century = 2100), (mm -= 40))
  else if (mm > 20) ((century = 2000), (mm -= 20))
  return `${century + Number(p.slice(0, 2))}-${String(mm).padStart(2, '0')}-${p.slice(4, 6)}`
}

/**
 * Limit dni wynagrodzenia chorobowego w roku: 33 dni, a 14 dni od roku następującego po roku,
 * w którym pracownik skończył 50 lat.
 */
export function employerDaysLimit(birthDate: string | null, year: number): number {
  if (!birthDate) return 33
  return year > Number(birthDate.slice(0, 4)) + 50 ? 14 : 33
}

export interface SickPart {
  code: string
  from: string
  to: string
  days: number
  rate: number
  amount: number
  /** null – przerwa bez świadczenia (np. okres wyczekiwania, kod 151) */
  paidBy: 'payer' | 'zus' | null
}

/** Średnia podstawa miesięczna po odliczeniu składek pracownika. */
export function benefitBase(monthlyGross: number[]): number {
  const g = monthlyGross.filter(n => n > 0)
  if (!g.length) return 0
  const avg = g.reduce((a, n) => a + n, 0) / g.length
  return round2(avg * (1 - EMPLOYEE_SOCIAL_RATE))
}

/** Stawka dzienna: 1/30 podstawy. */
export const dailyRate = (base: number) => round2(base / 30)

/**
 * Dzieli zwolnienie na część płatnika (331) i zasiłek (313 albo 314 przy wypadku przy pracy).
 * usedDays – dni wynagrodzenia chorobowego wykorzystane już w tym roku; paysBenefits – płatnik sam wypłaca zasiłki.
 */
export function splitSickLeave(opts: {
  from: string
  to: string
  cause: SickCause
  base: number
  usedDays: number
  limit: number
  /** limit w następnym roku (14 dni od roku po 50. urodzinach); brak = jak `limit` */
  nextYearLimit?: number
  paysBenefits: boolean
  letter?: string | null
  /** pierwszy dzień z prawem do świadczenia (po okresie wyczekiwania); wcześniejsze dni – kod 151 bez kwoty */
  paidFrom?: string | null
}): SickPart[] {
  if (
    opts.paidFrom &&
    opts.paidFrom > opts.from &&
    opts.cause !== 'work_accident' &&
    opts.cause !== 'commute_accident'
  ) {
    const lastUnpaid = addDays(opts.paidFrom, -1) < opts.to ? addDays(opts.paidFrom, -1) : opts.to
    const unpaid: SickPart = {
      code: '151',
      from: opts.from,
      to: lastUnpaid,
      days: daysBetween(opts.from, lastUnpaid),
      rate: 0,
      amount: 0,
      paidBy: null,
    }
    if (lastUnpaid >= opts.to) return [unpaid]
    return [unpaid, ...splitSickLeave({ ...opts, from: addDays(lastUnpaid, 1), paidFrom: null })]
  }
  const rate = (SICK_CAUSES.find(c => c.value === opts.cause) ?? SICK_CAUSES[0]).rate
  const total = daysBetween(opts.from, opts.to)
  if (total <= 0) return []
  const daily = dailyRate(opts.base)
  const benefitPaidBy = opts.paysBenefits ? 'payer' : 'zus'
  const amount = (days: number) => round2(daily * days * (rate / 100))
  if (opts.cause === 'work_accident')
    return [
      { code: '314', from: opts.from, to: opts.to, days: total, rate, amount: amount(total), paidBy: benefitPaidBy },
    ]
  // Zwolnienie przez Nowy Rok: gdy 31 grudnia pracownik ma jeszcze wynagrodzenie chorobowe, od 1 stycznia liczy się
  // nowy limit 33 / 14 dni; gdy ma już zasiłek, zasiłek trwa bez przerwy do końca zwolnienia (art. 92 KP)
  const yearEnd = `${opts.from.slice(0, 4)}-12-31`
  const daysThisYear = opts.to > yearEnd ? daysBetween(opts.from, yearEnd) : total
  if (daysThisYear < total && Math.max(0, opts.limit - opts.usedDays) >= daysThisYear) {
    const first = splitSickLeave({ ...opts, to: yearEnd })
    const rest = splitSickLeave({
      ...opts,
      from: addDays(yearEnd, 1),
      usedDays: 0,
      limit: opts.nextYearLimit ?? opts.limit,
      letter: null,
    })
    return [...first, ...rest]
  }
  const left = Math.max(0, opts.limit - opts.usedDays)
  const employerDays = Math.min(left, total)
  const parts: SickPart[] = []
  if (employerDays > 0) {
    const end = addDays(opts.from, employerDays - 1)
    parts.push({
      code: '331',
      from: opts.from,
      to: end,
      days: employerDays,
      rate,
      amount: amount(employerDays),
      paidBy: 'payer',
    })
  }
  if (total > employerDays) {
    const start = addDays(opts.from, employerDays)
    const days = total - employerDays
    parts.push({ code: '313', from: start, to: opts.to, days, rate, amount: amount(days), paidBy: benefitPaidBy })
  }
  // kod C: za pierwsze 5 dni nic nie przysługuje
  if (opts.letter === 'C' && parts.length) {
    let skip = Math.min(5, total)
    for (const p of parts) {
      const cut = Math.min(skip, p.days)
      p.amount = round2(Math.max(0, p.amount - daily * cut * (rate / 100)))
      skip -= cut
      if (!skip) break
    }
  }
  return parts
}

/** Przycina okres do miesiąca (RSA nie wykazuje dni spoza miesiąca raportu przy zasiłkach płaconych przez ZUS). */
export function clipToMonth(from: string, to: string, month: string): { from: string; to: string } | null {
  const [y, m] = month.split('-').map(Number)
  const start = `${month}-01`
  const end = fmt(new Date(Date.UTC(y, m, 0)))
  const f = from > start ? from : start
  const t = to < end ? to : end
  return f <= t ? { from: f, to: t } : null
}

/**
 * Okres wyczekiwania (art. 4 ustawy zasiłkowej): świadczenie chorobowe przysługuje po 30 dniach nieprzerwanego
 * ubezpieczenia chorobowego (90 dni przy dobrowolnym). Wlicza się poprzednie okresy ubezpieczenia, jeżeli przerwa
 * nie przekroczyła 30 dni. Zwraca pierwszy dzień z prawem do świadczenia albo null, gdy okres jest już spełniony
 * (albo nie ma daty początku ubezpieczenia).
 */
export function waitingPeriodEnd(opts: {
  /** początek ubezpieczenia u obecnego płatnika (data zatrudnienia) */
  start: string | null
  /** wcześniejsze okresy ubezpieczenia chorobowego (z eZUS, świadectw pracy albo wpisane ręcznie) */
  periods: { from: string; to: string | null }[]
  voluntary?: boolean
  /** absolwent zgłoszony w 90 dni od ukończenia szkoły, 10 lat obowiązkowego ubezpieczenia */
  exempt?: boolean
}): string | null {
  if (!opts.start || opts.exempt) return null
  const need = opts.voluntary ? 90 : 30
  const prior = opts.periods
    .filter(p => p.from < opts.start!)
    .map(p => ({ from: p.from, to: p.to && p.to < opts.start! ? p.to : addDays(opts.start!, -1) }))
    .sort((a, b) => (a.to < b.to ? 1 : -1))
  let chainStart = opts.start
  let priorDays = 0
  for (const p of prior) {
    // przerwa między końcem wcześniejszego okresu a początkiem kolejnego najwyżej 30 dni
    const gap = daysBetween(p.to, chainStart) - 2
    if (gap > 30) break
    if (p.from < chainStart) {
      priorDays += daysBetween(p.from, p.to < chainStart ? p.to : addDays(chainStart, -1))
      chainStart = p.from
    }
    if (priorDays >= need) return null
  }
  if (priorDays >= need) return null
  return addDays(opts.start, need - priorDays)
}

/** Rodzaje nieobecności z zasiłkiem albo przerwą w RSA (poza L4). */
export const BENEFIT_TYPES: Record<string, { codes: string[]; rates: number[] }> = {
  maternity: { codes: ['311'], rates: [100, 81.5, 80] },
  parental: { codes: ['319', '311'], rates: [70, 81.5, 100, 80] },
  paternity: { codes: ['327', '311'], rates: [100] },
  care: { codes: ['312'], rates: [80] },
}
export const BREAK_CODES: Record<string, string> = {
  unpaid: '111',
  childcare_leave: '121',
  excused_unpaid: '151',
  unexcused: '152',
}

/** Zasiłek (macierzyński, opiekuńczy) za okres: 1/30 podstawy za dzień razy procent. */
export function benefitPart(opts: {
  code: string
  from: string
  to: string
  base: number
  rate: number
  paysBenefits: boolean
}): SickPart {
  const days = daysBetween(opts.from, opts.to)
  return {
    code: opts.code,
    from: opts.from,
    to: opts.to,
    days,
    rate: opts.rate,
    amount: round2(dailyRate(opts.base) * days * (opts.rate / 100)),
    paidBy: opts.paysBenefits ? 'payer' : 'zus',
  }
}

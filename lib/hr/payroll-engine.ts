/**
 * Naliczanie listy płac za miesiąc (przepisy 2026) – czysta logika, bez bazy.
 *
 * Umowa o pracę:
 * - pensja z umowy (miesięczna albo godzinowa × godziny nominalne), proporcjonalnie przy zatrudnieniu
 *   od/do środka miesiąca,
 * - choroba i zasiłki: pensja pomniejszona o 1/30 za każdy dzień, wynagrodzenie chorobowe i zasiłki
 *   wypłacane przez płatnika (kwoty z Nieobecności) bez składek społecznych, ze zdrowotną i PIT,
 * - urlop bezpłatny, nieobecność nieusprawiedliwiona: pensja / dni robocze × dni robocze nieobecności,
 * - składki 13,71% (emerytalna i rentowa do rocznego limitu 30-krotności), zdrowotna 9%,
 * - PIT: koszty 250/300 zł, 12% (32% po przekroczeniu 120 000 zł podstawy w roku), kwota zmniejszająca
 *   300 zł przy PIT-2, ulga dla młodych do 26. urodzin (limit 85 528 zł przychodu w roku),
 *   PPK pracodawcy doliczane do przychodu,
 * - pracodawca: emerytalna 9,76%, rentowa 6,5%, wypadkowa (stopa firmy), FP 2,45% (podstawa ≥ minimalne,
 *   bez osób 55/60+ i w okresie ulgi), FGŚP 0,1%, PPK 1,5%.
 * Umowa zlecenie (kwota miesięczna z umowy): pełne składki z chorobową, koszty 20%, 12%, do 200 zł
 *   podatek zryczałtowany, ulga dla młodych. Student do 26 lat (zaznaczony w kartotece) – bez składek.
 * Umowa o dzieło: koszty 20%, 12%, do 200 zł zryczałtowany.
 */
import { polishHolidays } from '@/lib/hr/attendance/calendar'
import { fpExemptByAge } from '@/lib/zus/kedu'
import { PAYROLL_DEFAULTS, type PayrollParams } from '@/lib/hr/payroll-params'

export const PAYROLL_2026: PayrollParams = PAYROLL_DEFAULTS[2026]

export type PayrollContractType = 'employment_contract' | 'civil_law' | 'task_order'

export interface PayrollEmployeeInput {
  id: string
  name: string
  birthDate: string | null
  pesel: string | null
  pit2: boolean
  ppk: boolean
  elevatedCosts: boolean
  youthRelief: boolean
  /** zleceniobiorca – student/uczeń do 26 lat */
  student: boolean
  fpRelief: boolean
}

export interface PayrollContractInput {
  id: string
  type: PayrollContractType
  salary: number
  salaryType: 'monthly' | 'hourly' | 'project-based'
  hoursPerWeek: number
  startDate: string
  endDate: string | null
}

export interface PayrollAbsenceInput {
  type: string
  from: string
  to: string
  /** kwota świadczenia za cały wpis (wynagrodzenie chorobowe, zasiłek) */
  amount: number
  paidBy: 'payer' | 'zus' | null
  rsaCode: string | null
}

/** Narastająco od początku roku – z wcześniejszych list płac tej osoby. */
export interface PayrollYtd {
  socialBase: number
  taxBase: number
  youthExempt: number
}

export interface PayrollLine {
  label: string
  amount: number
}

export interface PayrollResult {
  employeeId: string
  contractId: string
  contractType: PayrollContractType
  /** pensja (podstawa składek społecznych) */
  salary: number
  /** w tym premia i dodatki */
  bonus: number
  /** wynagrodzenie chorobowe i zasiłki wypłacane przez płatnika */
  benefits: number
  gross: number
  socialEmployee: number
  socialBase: number
  health: number
  costs: number
  taxBase: number
  pit: number
  ppkEmployee: number
  ppkEmployer: number
  employerCost: number
  net: number
  youthExempt: number
  lines: PayrollLine[]
  warnings: string[]
}

const r2 = (n: number) => Math.round(n * 100) / 100
const r0 = (n: number) => Math.round(n)
const pct = (base: number, rate: number) => r2((base * rate) / 100)

const DAY = 86_400_000
const toDate = (s: string) => new Date(`${s}T00:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)
const daysIncl = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY) + 1

export function monthBounds(month: string) {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}`, days: last }
}

function clip(from: string, to: string, a: string, b: string): { from: string; to: string } | null {
  const f = from > a ? from : a
  const t = to < b ? to : b
  return f <= t ? { from: f, to: t } : null
}

/** Dni robocze (pon.–pt. bez świąt) w przedziale. */
export function workingDays(from: string, to: string): number {
  let n = 0
  const hol = new Map<string, string>()
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) for (const [k, v] of polishHolidays(y)) hol.set(k, v)
  for (let t = toDate(from).getTime(); t <= toDate(to).getTime(); t += DAY) {
    const d = new Date(t)
    const wd = d.getUTCDay()
    if (wd !== 0 && wd !== 6 && !hol.has(iso(d))) n++
  }
  return n
}

/** Wiek w dniu (pełne lata). */
export function ageOn(birthDate: string | null, date: string): number | null {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null
  let age = Number(date.slice(0, 4)) - Number(birthDate.slice(0, 4))
  if (date.slice(5) < birthDate.slice(5)) age--
  return age
}

/** Rodzaje nieobecności, za które pensję zmniejsza się o 1/30 za dzień (świadczenia z ZUS lub chorobowe). */
const BENEFIT_TYPES = new Set(['sick_leave', 'maternity', 'paternity', 'parental', 'care'])
/** Nieobecności niepłatne liczone dniami roboczymi. */
const UNPAID_TYPES = new Set(['unpaid', 'unexcused', 'excused_unpaid', 'childcare_leave', 'sabbatical'])

export function calculatePayroll(opts: {
  month: string
  employee: PayrollEmployeeInput
  contract: PayrollContractInput
  absences: PayrollAbsenceInput[]
  ytd: PayrollYtd
  accidentRatePct?: number
  /** premia, dodatki w miesiącu (oskładkowane i opodatkowane) */
  bonus?: number
  params?: PayrollParams
}): PayrollResult {
  const p = opts.params ?? PAYROLL_2026
  const R = p.rates
  const { employee: e, contract: c, ytd } = opts
  const mb = monthBounds(opts.month)
  const lines: PayrollLine[] = []
  const warnings: string[] = []
  const age = ageOn(e.birthDate, mb.to)
  // ulga dla młodych: przychody do dnia 26. urodzin włącznie – liczymy cały miesiąc, gdy kończy 26 lat po miesiącu
  const youth = e.youthRelief && age !== null && age < 26

  const employed = clip(c.startDate, c.endDate ?? '9999-12-31', mb.from, mb.to)
  let salary = 0
  let benefits = 0

  if (!employed) {
    warnings.push('Umowa nie obowiązuje w tym miesiącu')
  } else if (c.type === 'employment_contract') {
    const monthWork = workingDays(mb.from, mb.to)
    const fullTime = c.hoursPerWeek > 0 ? c.hoursPerWeek / 40 : 1
    let base = c.salary
    if (c.salaryType === 'hourly') {
      base = r2(c.salary * monthWork * 8 * fullTime)
      lines.push({ label: `Stawka godzinowa ${c.salary} zł × ${r2(monthWork * 8 * fullTime)} h nominalnych`, amount: base })
    } else {
      lines.push({ label: 'Wynagrodzenie zasadnicze z umowy', amount: base })
    }
    let pay = base
    if (employed.from !== mb.from || employed.to !== mb.to) {
      const wd = workingDays(employed.from, employed.to)
      pay = monthWork ? r2((base / monthWork) * wd) : 0
      lines.push({ label: `Część miesiąca: ${wd} z ${monthWork} dni roboczych`, amount: r2(pay - base) })
    }
    for (const a of opts.absences) {
      const part = clip(a.from, a.to, employed.from, employed.to)
      if (!part) continue
      if (BENEFIT_TYPES.has(a.type)) {
        const days = daysIncl(part.from, part.to)
        const cut = r2((base / 30) * days)
        pay = r2(pay - cut)
        lines.push({ label: `Potrącenie za ${days} dni choroby/zasiłku (1/30 za dzień)`, amount: -cut })
        if (a.paidBy === 'payer' && a.amount > 0) {
          const all = daysIncl(a.from, a.to)
          const amt = r2((a.amount * days) / all)
          benefits = r2(benefits + amt)
          lines.push({ label: a.rsaCode === '331' ? `Wynagrodzenie chorobowe (${days} dni)` : `Zasiłek wypłacany przez płatnika, kod ${a.rsaCode ?? ''} (${days} dni)`, amount: amt })
        }
      } else if (UNPAID_TYPES.has(a.type)) {
        const wd = workingDays(part.from, part.to)
        if (!wd) continue
        const cut = monthWork ? r2((base / monthWork) * wd) : 0
        pay = r2(pay - cut)
        lines.push({ label: `Nieobecność niepłatna: ${wd} dni roboczych`, amount: -cut })
      }
    }
    salary = Math.max(0, pay)
    if (salary > 0 && salary < r2(p.minWage * fullTime) && employed.from === mb.from && employed.to === mb.to && !opts.absences.length) {
      warnings.push(`Pensja poniżej minimalnego wynagrodzenia (${r2(p.minWage * fullTime)} zł przy tym wymiarze)`)
    }
  } else {
    if (c.salaryType === 'hourly') warnings.push('Zlecenie godzinowe: kwotę liczy rachunek z listy obecności, tutaj przyjęto stawkę jako kwotę miesięczną')
    salary = c.salary
    lines.push({ label: c.type === 'civil_law' ? 'Wynagrodzenie z umowy zlecenia' : 'Wynagrodzenie z umowy o dzieło', amount: salary })
  }

  const bonus = employed ? r2(Math.max(0, opts.bonus ?? 0)) : 0
  if (bonus > 0) {
    salary = r2(salary + bonus)
    lines.push({ label: 'Premia i dodatki', amount: bonus })
  }
  const gross = r2(salary + benefits)

  // ---------- składki społeczne pracownika ----------
  let socialEmployee = 0
  let socialBase = 0
  const contributions = c.type === 'employment_contract' || (c.type === 'civil_law' && !(e.student && age !== null && age < 26))
  if (contributions && salary > 0) {
    socialBase = salary
    const capLeft = Math.max(0, p.annualCap - ytd.socialBase)
    const capped = Math.min(salary, capLeft)
    if (capped < salary) warnings.push(`Przekroczony roczny limit podstawy emerytalnej i rentowej (${p.annualCap.toLocaleString('pl-PL')} zł)`)
    socialEmployee = r2(pct(capped, R.pension) + pct(capped, R.disabilityEmployee) + pct(salary, R.sickness))
    lines.push({ label: `Składki społeczne pracownika (${R.pension}% + ${R.disabilityEmployee}% + ${R.sickness}%)`, amount: -socialEmployee })
  }

  // ---------- zdrowotna ----------
  const health = contributions || c.type === 'employment_contract' ? pct(gross - socialEmployee, R.health) : 0
  if (health) lines.push({ label: `Składka zdrowotna ${R.health}%`, amount: -health })

  // ---------- PPK ----------
  const ppkOn = e.ppk && c.type !== 'task_order'
  const ppkEmployee = ppkOn ? pct(salary, R.ppkEmployee) : 0
  const ppkEmployer = ppkOn ? pct(salary, R.ppkEmployer) : 0

  // ---------- PIT ----------
  let costs = 0
  let taxBase = 0
  let pit = 0
  let youthExempt = 0
  const taxable = r2(gross + ppkEmployer)
  if (c.type !== 'employment_contract' && gross <= p.flatLimit && gross > 0) {
    pit = r0((gross * R.taxLow) / 100)
    lines.push({ label: `Podatek zryczałtowany ${R.taxLow}% (umowa do ${p.flatLimit} zł)`, amount: -pit })
  } else if (taxable > 0) {
    let exempt = 0
    if (youth && c.type !== 'task_order') {
      exempt = Math.min(taxable, Math.max(0, p.youthLimit - ytd.youthExempt))
      youthExempt = r2(exempt)
      if (exempt > 0) lines.push({ label: 'Ulga dla młodych (do 26 lat) – przychód zwolniony z PIT', amount: exempt })
      if (exempt < taxable) warnings.push(`Przekroczony roczny limit ulgi dla młodych (${p.youthLimit.toLocaleString('pl-PL')} zł)`)
    }
    const left = r2(taxable - exempt)
    if (left > 0) {
      const socialOnTaxable = taxable > 0 ? r2((socialEmployee * left) / taxable) : 0
      if (c.type === 'employment_contract') costs = e.elevatedCosts ? p.costs.elevated : p.costs.standard
      else costs = r2((left - socialOnTaxable) * 0.2)
      costs = Math.min(costs, Math.max(0, left - socialOnTaxable))
      taxBase = Math.max(0, r0(left - socialOnTaxable - costs))
      const before = ytd.taxBase
      const low = Math.max(0, Math.min(taxBase, p.taxThreshold - before))
      const high = taxBase - low
      let tax = (low * R.taxLow) / 100 + (high * R.taxHigh) / 100
      if (high > 0) warnings.push('Przekroczony próg podatkowy – nadwyżka opodatkowana wyższą stawką')
      if (c.type === 'employment_contract' && e.pit2) tax -= p.monthlyReduction
      pit = Math.max(0, r0(tax))
      lines.push({
        label: `Zaliczka PIT od ${taxBase} zł (koszty ${costs} zł${c.type === 'employment_contract' && e.pit2 ? `, PIT-2: −${p.monthlyReduction} zł` : ''})`,
        amount: -pit,
      })
    }
  }

  if (ppkEmployee) lines.push({ label: `PPK pracownika ${R.ppkEmployee}%`, amount: -ppkEmployee })

  // ---------- koszt pracodawcy ----------
  let employerCost = 0
  if (contributions && salary > 0) {
    const capLeft = Math.max(0, p.annualCap - ytd.socialBase)
    const capped = Math.min(salary, capLeft)
    const fpExempt = e.fpRelief || (e.pesel ? fpExemptByAge(e.pesel, opts.month) : false)
    const accident = opts.accidentRatePct && opts.accidentRatePct > 0 ? opts.accidentRatePct : R.accidentDefault
    const fp = !fpExempt && salary >= p.minWage ? pct(salary, R.fp) : 0
    const fgsp = fpExempt ? 0 : pct(salary, R.fgsp)
    employerCost = r2(pct(capped, R.pension) + pct(capped, R.disabilityEmployer) + pct(salary, accident) + fp + fgsp)
  }
  employerCost = r2(employerCost + ppkEmployer)

  const net = r2(gross - socialEmployee - health - pit - ppkEmployee)

  return {
    employeeId: e.id,
    contractId: c.id,
    contractType: c.type,
    salary: r2(salary),
    bonus,
    benefits,
    gross,
    socialEmployee,
    socialBase: r2(socialBase),
    health,
    costs: r2(costs),
    taxBase,
    pit,
    ppkEmployee,
    ppkEmployer,
    employerCost,
    net,
    youthExempt,
    lines,
    warnings,
  }
}

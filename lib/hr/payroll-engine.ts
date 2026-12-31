/**
 * Naliczanie listy płac za miesiąc (przepisy 2026) – czysta logika, bez bazy.
 *
 * Umowa o pracę:
 * - pensja z umowy (miesięczna albo godzinowa × godziny nominalne), proporcjonalnie przy zatrudnieniu
 *   od/do środka miesiąca,
 * - choroba i zasiłki: pensja pomniejszona o 1/30 za każdy dzień, wynagrodzenie chorobowe i zasiłki
 *   wypłacane przez płatnika (kwoty z Nieobecności) bez składek społecznych, z PIT; zdrowotna tylko od wynagrodzenia
 *   chorobowego (331) – zasiłek z ubezpieczenia społecznego nie jest podstawą zdrowotnej (art. 81 ust. 1 i 5 ustawy
 *   o świadczeniach opieki zdrowotnej) ani kosztem firmy, bo rozlicza go ZUS,
 * - urlop bezpłatny, nieobecność nieusprawiedliwiona: pensja / dni robocze × dni robocze nieobecności,
 * - składki 13,71% (emerytalna i rentowa do rocznego limitu 30-krotności), zdrowotna 9%, nie więcej niż zaliczka PIT
 *   liczona wg zasad z 31.12.2021 r. (art. 83 tej ustawy),
 * - PIT: koszty 250/300 zł, 12% (32% po przekroczeniu 120 000 zł podstawy w roku), kwota zmniejszająca
 *   300 zł przy PIT-2, ulga dla młodych do 26. urodzin (limit 85 528 zł przychodu w roku),
 *   PPK pracodawcy doliczane do przychodu,
 * - pracodawca: emerytalna 9,76%, rentowa 6,5%, wypadkowa (stopa firmy), FP 2,45% (podstawa ≥ minimalne
 *   w przeliczeniu na pełny miesiąc,
 *   bez osób 55/60+ i w okresie ulgi), FGŚP 0,1%, PPK 1,5%.
 * Umowa zlecenie (kwota miesięczna z umowy): pełne składki z chorobową, koszty 20%, 12%, do 200 zł
 *   podatek zryczałtowany, ulga dla młodych. Student do 26 lat (zaznaczony w kartotece) – bez składek.
 * Umowa o dzieło: koszty 20%, 12%, do 200 zł zryczałtowany.
 */
import { APP_LOCALE } from '@/lib/country'
import { polishHolidays } from '@/lib/hr/attendance/calendar'
import { voluntarySicknessCap } from '@/lib/settlement/zus'
import { fpExemptByAge } from '@/lib/zus/kedu'
import { PAYROLL_DEFAULTS, type PayrollParams } from '@/lib/hr/payroll-params'
import { round2, roundWhole } from '@/lib/utils'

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
  /** Zlecenie: dobrowolne ubezpieczenie chorobowe (przy umowie o pracę chorobowe jest zawsze). */
  voluntarySickness: boolean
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

/** Karta sportowa na liście płac (lib/hr/sport-cards.ts). */
export interface PayrollSportCardInput {
  /** świadczenie w naturze ze środków firmy: PIT i składki ZUS */
  incomeZus: number
  /** świadczenie z ZFŚS ponad roczne zwolnienie: tylko PIT, bez ZUS */
  incomeZfssTaxable: number
  /** potrącenie z wynagrodzenia netto (część płacona przez pracownika) */
  deduction: number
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
  /** w tym zasiłki z ubezpieczenia społecznego (bez wynagrodzenia chorobowego 331) – rozlicza je ZUS */
  zusBenefits: number
  /** karta sportowa ze środków firmy – świadczenie w naturze w podstawie ZUS i PIT (zawarte w salary) */
  sportCardIncome: number
  /** karta sportowa z ZFŚS ponad zwolnienie – tylko w podstawie PIT */
  sportCardZfssTaxable: number
  /** potrącenie z wynagrodzenia za kartę sportową */
  sportCardDeduction: number
  gross: number
  socialEmployee: number
  socialBase: number
  /** podstawa emerytalna i rentowa po rocznym limicie (30-krotność) */
  pensionBase?: number
  health: number
  /** składka zdrowotna obniżona do wysokości zaliczki (art. 83) */
  healthCapped: boolean
  /** podstawa w przeliczeniu na pełny miesiąc – próg składki na Fundusz Pracy */
  fpMonthly: number
  costs: number
  taxBase: number
  pit: number
  ppkEmployee: number
  ppkEmployer: number
  employerCost: number
  net: number
  youthExempt: number
  /** rozbicie składek i ulgi – do listy płac zbiorczej (kolumny E, R, C / E, R, W, FP, FGŚP, FEP) */
  breakdown: PayrollBreakdown
  lines: PayrollLine[]
  warnings: string[]
}

export interface PayrollBreakdown {
  employee: { pension: number; disability: number; sickness: number }
  employer: { pension: number; disability: number; accident: number; fp: number; fgsp: number; fep: number }
  /** kwota zmniejszająca podatek (PIT-2) odjęta w miesiącu */
  reduction: number
}

const r0 = roundWhole
const pct = (base: number, rate: number) => round2((base * rate) / 100)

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
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++)
    for (const [k, v] of polishHolidays(y)) hol.set(k, v)
  for (let t = toDate(from).getTime(); t <= toDate(to).getTime(); t += DAY) {
    const d = new Date(t)
    const wd = d.getUTCDay()
    if (wd !== 0 && wd !== 6 && !hol.has(iso(d))) n++
  }
  return n
}

/**
 * Dni do przepracowania (wymiar czasu pracy): dni robocze minus dzień wolny za święto w sobotę. Święto w innym dniu
 * niż niedziela obniża wymiar o 8 godzin (art. 130 § 2 KP), np. sierpień i grudzień 2026 r.: 20 dni, a nie 21.
 */
export function obligedDays(from: string, to: string): number {
  let saturdays = 0
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++)
    for (const d of polishHolidays(y).keys()) if (d >= from && d <= to && toDate(d).getUTCDay() === 6) saturdays++
  return Math.max(0, workingDays(from, to) - saturdays)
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
/** Zasiłki z ubezpieczenia macierzyńskiego – jedyne zasiłki objęte ulgą dla młodych (art. 21 ust. 1 pkt 148 lit. e PIT). */
const MATERNITY_CODES = new Set(['311', '319', '327'])
/** Zasady PIT z 31.12.2021 r. do limitu składki zdrowotnej: 17% i 1/12 kwoty zmniejszającej (525,12 zł rocznie). */
const TAX_2021 = { rate: 0.17, reduction: 43.76 }

/** Nieobecności niepłatne liczone dniami roboczymi. */
const UNPAID_TYPES = new Set(['unpaid', 'unexcused', 'excused_unpaid', 'childcare_leave', 'sabbatical'])

/** Dni robocze zatrudnienia w miesiącu, w których pracownik nie miał choroby, zasiłku ani niepłatnej nieobecności. */
function workedDays(employed: { from: string; to: string }, absences: PayrollAbsenceInput[]): number {
  let n = 0
  for (let t = toDate(employed.from).getTime(); t <= toDate(employed.to).getTime(); t += DAY) {
    const d = iso(new Date(t))
    const off = absences.some(a => (BENEFIT_TYPES.has(a.type) || UNPAID_TYPES.has(a.type)) && a.from <= d && d <= a.to)
    if (!off) n += workingDays(d, d)
  }
  return n
}

export function calculatePayroll(opts: {
  month: string
  employee: PayrollEmployeeInput
  contract: PayrollContractInput
  absences: PayrollAbsenceInput[]
  ytd: PayrollYtd
  accidentRatePct?: number
  /** premia, dodatki w miesiącu (oskładkowane i opodatkowane) */
  bonus?: number
  /** karta sportowa w miesiącu (Kadry → Karty sportowe): świadczenie w naturze i potrącenie z wynagrodzenia */
  sportCard?: PayrollSportCardInput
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
  let zusBenefits = 0
  let maternityBenefits = 0
  let monthlyPay = 0

  if (!employed) {
    warnings.push('Umowa nie obowiązuje w tym miesiącu')
  } else if (c.type === 'employment_contract') {
    const monthWork = obligedDays(mb.from, mb.to)
    const fullTime = c.hoursPerWeek > 0 ? c.hoursPerWeek / 40 : 1
    let base = c.salary
    if (c.salaryType === 'hourly') {
      base = round2(c.salary * monthWork * 8 * fullTime)
      lines.push({
        label: `Stawka godzinowa ${c.salary} zł × ${round2(monthWork * 8 * fullTime)} h nominalnych`,
        amount: base,
      })
    } else {
      lines.push({ label: 'Wynagrodzenie zasadnicze z umowy', amount: base })
    }
    let pay = base
    monthlyPay = base
    if (employed.from !== mb.from || employed.to !== mb.to) {
      const wd = obligedDays(employed.from, employed.to)
      pay = monthWork ? round2((base / monthWork) * wd) : 0
      lines.push({ label: `Część miesiąca: ${wd} z ${monthWork} dni roboczych`, amount: round2(pay - base) })
    }
    for (const a of opts.absences) {
      const part = clip(a.from, a.to, employed.from, employed.to)
      if (!part) continue
      if (BENEFIT_TYPES.has(a.type)) {
        const days = daysIncl(part.from, part.to)
        const cut = round2((base / 30) * days)
        pay = round2(pay - cut)
        lines.push({ label: `Potrącenie za ${days} dni choroby/zasiłku (1/30 za dzień)`, amount: -cut })
        if (a.paidBy === 'payer' && a.amount > 0) {
          const all = daysIncl(a.from, a.to)
          const amt = round2((a.amount * days) / all)
          benefits = round2(benefits + amt)
          // Choroba bez kodu to wynagrodzenie od pracodawcy (starsze wpisy)
          const sickPay = a.rsaCode === '331' || (!a.rsaCode && a.type === 'sick_leave')
          if (!sickPay) zusBenefits = round2(zusBenefits + amt)
          if (!sickPay && MATERNITY_CODES.has(a.rsaCode ?? '')) maternityBenefits = round2(maternityBenefits + amt)
          lines.push({
            label: sickPay
              ? `Wynagrodzenie chorobowe (${days} dni)`
              : `Zasiłek wypłacany przez płatnika, kod ${a.rsaCode ?? ''} (${days} dni)`,
            amount: amt,
          })
        }
      } else if (UNPAID_TYPES.has(a.type)) {
        const wd = workingDays(part.from, part.to)
        if (!wd) continue
        const cut = monthWork ? round2((base / monthWork) * Math.min(wd, monthWork)) : 0
        pay = round2(pay - cut)
        lines.push({ label: `Nieobecność niepłatna: ${wd} dni roboczych`, amount: -cut })
      }
    }
    // 1/30 za dzień dotyczy przepracowanej części miesiąca (§ 11 rozporządzenia z 29.05.1996 r.): bez ani jednego
    // przepracowanego dnia wynagrodzenia nie ma (np. cały luty), a przy 30 dniach choroby w miesiącu 31-dniowym
    // przepracowany dzień liczymy z wymiaru czasu pracy (stanowisko GIP)
    if (opts.absences.some(a => BENEFIT_TYPES.has(a.type) && clip(a.from, a.to, employed.from, employed.to))) {
      const worked = workedDays(employed, opts.absences)
      const fair = !worked ? 0 : pay <= 0 && monthWork ? round2((base / monthWork) * Math.min(worked, monthWork)) : pay
      if (fair !== pay) {
        lines.push({
          label: worked
            ? `Wynagrodzenie za przepracowane dni robocze: ${worked}`
            : 'Brak przepracowanych dni w miesiącu',
          amount: round2(fair - pay),
        })
        pay = fair
      }
    }
    salary = Math.max(0, pay)
    if (
      salary > 0 &&
      salary < round2(p.minWage * fullTime) &&
      employed.from === mb.from &&
      employed.to === mb.to &&
      !opts.absences.length
    ) {
      warnings.push(`Pensja poniżej minimalnego wynagrodzenia (${round2(p.minWage * fullTime)} zł przy tym wymiarze)`)
    }
  } else {
    if (c.salaryType === 'hourly')
      warnings.push(
        'Zlecenie godzinowe: kwotę liczy rachunek z listy obecności, tutaj przyjęto stawkę jako kwotę miesięczną',
      )
    salary = c.salary
    monthlyPay = c.salary
    lines.push({
      label: c.type === 'civil_law' ? 'Wynagrodzenie z umowy zlecenia' : 'Wynagrodzenie z umowy o dzieło',
      amount: salary,
    })
  }

  const bonus = employed ? round2(Math.max(0, opts.bonus ?? 0)) : 0
  if (bonus > 0) {
    salary = round2(salary + bonus)
    lines.push({ label: 'Premia i dodatki', amount: bonus })
  }
  const sc = employed ? opts.sportCard : undefined
  const sportCardIncome = round2(Math.max(0, sc?.incomeZus ?? 0))
  const sportCardZfssTaxable = round2(Math.max(0, sc?.incomeZfssTaxable ?? 0))
  const sportCardDeduction = round2(Math.max(0, sc?.deduction ?? 0))
  if (sportCardIncome > 0) {
    salary = round2(salary + sportCardIncome)
    lines.push({
      label: 'Karta sportowa opłacona przez firmę (świadczenie w naturze, ZUS i PIT)',
      amount: sportCardIncome,
    })
  }
  if (sportCardZfssTaxable > 0)
    lines.push({
      label: 'Karta sportowa z ZFŚS ponad roczne zwolnienie (tylko PIT, bez ZUS)',
      amount: sportCardZfssTaxable,
    })
  const gross = round2(salary + benefits)

  // składki społeczne pracownika
  let socialEmployee = 0
  let socialBase = 0
  let pensionBase = 0
  const bd: PayrollBreakdown = {
    employee: { pension: 0, disability: 0, sickness: 0 },
    employer: { pension: 0, disability: 0, accident: 0, fp: 0, fgsp: 0, fep: 0 },
    reduction: 0,
  }
  const contributions =
    c.type === 'employment_contract' || (c.type === 'civil_law' && !(e.student && age !== null && age < 26))
  if (contributions && salary > 0) {
    socialBase = salary
    const capLeft = Math.max(0, p.annualCap - ytd.socialBase)
    const capped = Math.min(salary, capLeft)
    pensionBase = capped
    if (capped < salary)
      warnings.push(
        `Przekroczony roczny limit podstawy emerytalnej i rentowej (${p.annualCap.toLocaleString(APP_LOCALE)} zł)`,
      )
    bd.employee = {
      pension: pct(capped, R.pension),
      disability: pct(capped, R.disabilityEmployee),
      sickness:
        c.type === 'employment_contract'
          ? pct(salary, R.sickness)
          : e.voluntarySickness
            ? pct(Math.min(salary, voluntarySicknessCap(p.year)), R.sickness)
            : 0,
    }
    socialEmployee = round2(bd.employee.pension + bd.employee.disability + bd.employee.sickness)
    lines.push({
      label: `Składki społeczne pracownika (${R.pension}% + ${R.disabilityEmployee}%${bd.employee.sickness ? ` + ${R.sickness}%` : ''})`,
      amount: -socialEmployee,
    })
  }

  // zdrowotna: pensja i wynagrodzenie chorobowe, bez zasiłków
  const healthBase = Math.max(0, round2(gross - zusBenefits - socialEmployee))
  let health = contributions || c.type === 'employment_contract' ? pct(healthBase, R.health) : 0

  // Ppk
  const ppkOn = e.ppk && c.type !== 'task_order'
  const ppkEmployee = ppkOn ? pct(salary, R.ppkEmployee) : 0
  const ppkEmployer = ppkOn ? pct(salary, R.ppkEmployer) : 0

  // Koszty uzyskania przysługują od pensji i wynagrodzenia chorobowego, nie od samego zasiłku
  const workIncome = round2(gross - zusBenefits)
  const employmentCosts = workIncome > 0 ? (e.elevatedCosts ? p.costs.elevated : p.costs.standard) : 0

  // Limit zdrowotnej (art. 83 ust. 1, 2a i 2b): nie więcej niż zaliczka wg zasad z 31.12.2021 r., także przy uldze
  // dla młodych (liczona tak, jakby ulgi nie było). Przy zleceniu z kosztami 20% limit jest zawsze wyższy niż 9%.
  let healthCapped = false
  if (health > 0 && c.type === 'employment_contract') {
    const base2021 = Math.max(0, r0(gross + ppkEmployer + sportCardZfssTaxable - socialEmployee - employmentCosts))
    const limit = round2(Math.max(0, base2021 * TAX_2021.rate - (e.pit2 ? TAX_2021.reduction : 0)))
    if (limit < health) {
      health = limit
      healthCapped = true
    }
  }
  if (health || healthCapped)
    lines.push({
      label: `Składka zdrowotna ${R.health}%${healthCapped ? ', obniżona do wysokości zaliczki na podatek' : ''}`,
      amount: -health,
    })

  // Pit
  let costs = 0
  let taxBase = 0
  let pit = 0
  let youthExempt = 0
  const taxable = round2(gross + ppkEmployer + sportCardZfssTaxable)
  const flatGross = round2(gross + sportCardZfssTaxable)
  if (c.type !== 'employment_contract' && flatGross <= p.flatLimit && flatGross > 0) {
    pit = r0((flatGross * R.taxLow) / 100)
    lines.push({ label: `Podatek zryczałtowany ${R.taxLow}% (umowa do ${p.flatLimit} zł)`, amount: -pit })
  } else if (taxable > 0) {
    let exempt = 0
    // Zasiłek chorobowy, wypadkowy i opiekuńczy nie są objęte ulgą dla młodych
    const eligible = round2(taxable - (zusBenefits - maternityBenefits))
    if (youth && c.type !== 'task_order') {
      exempt = Math.min(eligible, Math.max(0, p.youthLimit - ytd.youthExempt))
      youthExempt = round2(exempt)
      if (exempt > 0) lines.push({ label: 'Ulga dla młodych (do 26 lat) – przychód zwolniony z PIT', amount: exempt })
      if (exempt < eligible)
        warnings.push(`Przekroczony roczny limit ulgi dla młodych (${p.youthLimit.toLocaleString(APP_LOCALE)} zł)`)
    }
    const left = round2(taxable - exempt)
    if (left > 0) {
      // Składki i koszty dotyczą przychodu z pracy; część objęta ulgą nie daje odliczeń
      const socialOnTaxable = eligible > 0 ? round2((socialEmployee * (eligible - exempt)) / eligible) : 0
      if (c.type === 'employment_contract') costs = eligible > exempt ? employmentCosts : 0
      else costs = round2((left - socialOnTaxable) * 0.2)
      costs = Math.min(costs, Math.max(0, left - socialOnTaxable))
      taxBase = Math.max(0, r0(left - socialOnTaxable - costs))
      const before = ytd.taxBase
      const low = Math.max(0, Math.min(taxBase, p.taxThreshold - before))
      const high = taxBase - low
      let tax = (low * R.taxLow) / 100 + (high * R.taxHigh) / 100
      if (high > 0) warnings.push('Przekroczony próg podatkowy – nadwyżka opodatkowana wyższą stawką')
      // PIT-2 (art. 32 ust. 3 i art. 41 ust. 1 PIT): umowa o pracę, zlecenie i dzieło, gdy złożono oświadczenie.
      if (e.pit2) {
        bd.reduction = round2(Math.min(p.monthlyReduction, Math.max(0, tax)))
        tax -= p.monthlyReduction
      }
      pit = Math.max(0, r0(tax))
      lines.push({
        label: `Zaliczka PIT od ${taxBase} zł (koszty ${costs} zł${e.pit2 ? `, PIT-2: −${p.monthlyReduction} zł` : ''})`,
        amount: -pit,
      })
    }
  }

  if (ppkEmployee) lines.push({ label: `PPK pracownika ${R.ppkEmployee}%`, amount: -ppkEmployee })

  // Fundusz Pracy: podstawa w przeliczeniu na pełny miesiąc co najmniej równa minimalnemu wynagrodzeniu
  // (art. 259 ustawy o rynku pracy) – zatrudnienie od połowy miesiąca albo choroba nie zwalnia ze składki
  const fpMonthly = round2(Math.max(salary, employed ? monthlyPay + bonus + sportCardIncome : 0))

  // koszt pracodawcy
  let employerCost = 0
  if (contributions && salary > 0) {
    const capLeft = Math.max(0, p.annualCap - ytd.socialBase)
    const capped = Math.min(salary, capLeft)
    const fpExempt = e.fpRelief || (e.pesel ? fpExemptByAge(e.pesel, opts.month) : false)
    const accident = opts.accidentRatePct && opts.accidentRatePct > 0 ? opts.accidentRatePct : R.accidentDefault
    const fp = !fpExempt && fpMonthly >= p.minWage ? pct(salary, R.fp) : 0
    const fgsp = fpExempt ? 0 : pct(salary, R.fgsp)
    bd.employer = {
      pension: pct(capped, R.pension),
      disability: pct(capped, R.disabilityEmployer),
      accident: pct(salary, accident),
      fp,
      fgsp,
      fep: 0,
    }
    employerCost = round2(bd.employer.pension + bd.employer.disability + bd.employer.accident + fp + fgsp)
  }
  employerCost = round2(employerCost + ppkEmployer)

  // świadczenie w naturze (karta) nie jest wypłacane w gotówce, a część płacona przez pracownika jest potrącana
  if (sportCardIncome > 0)
    lines.push({ label: 'Karta sportowa – wartość świadczenia (nie do wypłaty)', amount: -sportCardIncome })
  if (sportCardDeduction > 0) lines.push({ label: 'Potrącenie za kartę sportową', amount: -sportCardDeduction })
  const net = round2(gross - socialEmployee - health - pit - ppkEmployee - sportCardIncome - sportCardDeduction)
  if (sportCardIncome + sportCardDeduction > 0 && net < 0)
    warnings.push('Po odliczeniu karty sportowej wypłata jest ujemna – sprawdź potrącenie')

  return {
    employeeId: e.id,
    contractId: c.id,
    contractType: c.type,
    salary: round2(salary),
    bonus,
    benefits,
    zusBenefits,
    sportCardIncome,
    sportCardZfssTaxable,
    sportCardDeduction,
    gross,
    socialEmployee,
    socialBase: round2(socialBase),
    pensionBase: round2(pensionBase),
    health,
    healthCapped,
    fpMonthly,
    costs: round2(costs),
    taxBase,
    pit,
    ppkEmployee,
    ppkEmployer,
    employerCost,
    net,
    youthExempt,
    breakdown: bd,
    lines,
    warnings,
  }
}

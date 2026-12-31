/**
 * Lista płac zbiorcza – zestawienie wszystkich list płac i rachunków z miesiąca (albo wybranych list)
 * w układzie znanym z programów kadrowo-płacowych: dla każdej osoby elementy wypłaty (opodatkowane /
 * nieopodatkowane), składki pracownika (E, R, C) i płatnika (E, R, W, FP, FGŚP, FEP), PPK, zaliczka PIT,
 * zdrowotna, koszty, ulga, do wypłaty (ROR / gotówka), a na końcu podsumowanie i kwota słownie.
 * Czysta logika bez bazy – testy w tests/payroll-summary.test.ts.
 */
import { APP_LOCALE } from '@/lib/country'
import { amountToWords } from '@/lib/hr/attendance/words'
import { round2 } from '@/lib/utils'

export interface SummaryEntryInput {
  id: string
  payroll_list_id: string
  employee_id: string
  contract_id: string | null
  contract_type: string
  gross_salary: number | string | null
  bonuses: number | string | null
  zus_employee: number | string | null
  zus_employer: number | string | null
  zus_ppk: number | string | null
  pit_tax: number | string | null
  health_insurance: number | string | null
  net_salary: number | string | null
  costs_amount: number | string | null
  details?: Record<string, unknown> | null
}

export interface SummaryListInput {
  id: string
  name: string
}
export interface SummaryEmployeeInput {
  id: string
  first_name?: string | null
  last_name?: string | null
  bank_account?: string | null
}
export interface SummaryContractInput {
  id: string
  contract_number?: string | null
  salary_gross?: number | string | null
  salary_type?: string | null
}

export interface Contrib3 {
  e: number
  r: number
  c: number
  sum: number
}
export interface Payer6 {
  e: number
  r: number
  w: number
  fp: number
  fgsp: number
  fep: number
  sum: number
}
export interface Ppk {
  employeeBasic: number
  employeeExtra: number
  employerBasic: number
  employerExtra: number
}
export interface Element {
  label: string
  taxable: number
  nontaxable: number
}

export interface SummaryItem {
  listName: string
  contractNumber: string | null
  contractType: string
  rate: string | null
  elements: Element[]
  taxable: number
  nontaxable: number
  /** wynagrodzenie chorobowe i zasiłki wypłacane przez płatnika (w tym w „taxable”) */
  benefits: number
  /** false – lista bez rozbicia składek (np. wgrana od księgowej albo naliczona przed 11.12.2026) */
  detailed: boolean
  employee: Contrib3
  payer: Payer6
  ppk: Ppk
  pit: number
  health: number
  costs: number
  reduction: number
  net: number
  bank: number
  cash: number
}

export interface SummaryPerson {
  lp: number
  name: string
  items: SummaryItem[]
  taxable: number
  nontaxable: number
  net: number
  bank: number
  cash: number
}

export interface SummaryTotals {
  wages: { taxable: number; nontaxable: number }
  benefits: { taxable: number; nontaxable: number }
  taxable: number
  nontaxable: number
  employee: Contrib3
  payer: Payer6
  ppk: Ppk
  pit: number
  health: number
  costs: number
  reduction: number
  net: number
  bank: number
  cash: number
  people: number
  items: number
  words: string
  /** liczba pozycji bez rozbicia składek (wtedy E, R, C pokazujemy jako sumę) */
  notDetailed: number
}

export interface PayrollSummary {
  people: SummaryPerson[]
  totals: SummaryTotals
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const zero3 = (): Contrib3 => ({ e: 0, r: 0, c: 0, sum: 0 })
const zero6 = (): Payer6 => ({ e: 0, r: 0, w: 0, fp: 0, fgsp: 0, fep: 0, sum: 0 })
const zeroPpk = (): Ppk => ({ employeeBasic: 0, employeeExtra: 0, employerBasic: 0, employerExtra: 0 })

const BASE_LABEL: Record<string, string> = {
  employment_contract: 'Wynagrodzenie zasadnicze',
  civil_law: 'Umowa zlecenie',
  task_order: 'Umowa o dzieło',
  b2b: 'Wynagrodzenie B2B',
}

const money = (x: number) =>
  x.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ /g, ' ')

/** „8 898,00 PLN / mies.” – stawka z umowy. */
export function rateLabel(c: SummaryContractInput | undefined): string | null {
  if (!c || !(n(c.salary_gross) > 0)) return null
  const unit = c.salary_type === 'hourly' ? 'godz.' : c.salary_type === 'project-based' ? 'umowę' : 'mies.'
  return `${money(n(c.salary_gross))} PLN / ${unit}`
}

/** Kwota słownie jak w programach płacowych: „... PLN 03/100”. */
export function amountWordsPln(amount: number): string {
  const w = amountToWords(amount)
  const i = w.lastIndexOf(' ')
  return `${amount < 0 ? 'minus ' : ''}${w.slice(0, i)} PLN ${w.slice(i + 1)}`
}

function itemOf(
  e: SummaryEntryInput,
  list: SummaryListInput | undefined,
  contract: SummaryContractInput | undefined,
  emp: SummaryEmployeeInput | undefined,
): SummaryItem {
  const d = (e.details ?? {}) as Record<string, unknown>
  const bd = d.breakdown as
    { employee?: Record<string, number>; employer?: Record<string, number>; reduction?: number } | undefined
  const bonus = n(e.bonuses)
  const benefits = n(d.benefits)
  const base = n(e.gross_salary)
  const elements: Element[] = []
  if (base)
    elements.push({ label: BASE_LABEL[e.contract_type] ?? 'Wynagrodzenie', taxable: round2(base), nontaxable: 0 })
  if (bonus) elements.push({ label: 'Premia i dodatki', taxable: round2(bonus), nontaxable: 0 })
  if (benefits) elements.push({ label: 'Wynagrodzenie chorobowe i zasiłki', taxable: round2(benefits), nontaxable: 0 })
  const taxable = round2(elements.reduce((a, x) => a + x.taxable, 0))
  const nontaxable = round2(elements.reduce((a, x) => a + x.nontaxable, 0))

  const ppkEmployer = n(d.ppkEmployer)
  let employee: Contrib3
  let payer: Payer6
  const detailed = !!bd?.employee && !!bd?.employer
  if (detailed) {
    const ee = bd!.employee!
    const er = bd!.employer!
    employee = { e: n(ee.pension), r: n(ee.disability), c: n(ee.sickness), sum: 0 }
    employee.sum = round2(employee.e + employee.r + employee.c)
    payer = {
      e: n(er.pension),
      r: n(er.disability),
      w: n(er.accident),
      fp: n(er.fp),
      fgsp: n(er.fgsp),
      fep: n(er.fep),
      sum: 0,
    }
    payer.sum = round2(payer.e + payer.r + payer.w + payer.fp + payer.fgsp + payer.fep)
  } else {
    // bez rozbicia: znamy tylko sumy (zus_employer z naliczenia zawiera PPK pracodawcy – odejmujemy je)
    employee = { ...zero3(), sum: round2(n(e.zus_employee)) }
    payer = { ...zero6(), sum: round2(Math.max(0, n(e.zus_employer) - ppkEmployer)) }
  }
  const net = round2(n(e.net_salary))
  const bank = emp?.bank_account && String(emp.bank_account).replace(/\s/g, '').length >= 10 ? net : 0
  return {
    listName: list?.name ?? '',
    contractNumber: contract?.contract_number?.trim() || null,
    contractType: e.contract_type,
    rate: rateLabel(contract),
    elements,
    taxable,
    nontaxable,
    benefits: round2(benefits),
    detailed,
    employee,
    payer,
    ppk: {
      employeeBasic: round2(n(e.zus_ppk)),
      employeeExtra: 0,
      employerBasic: round2(ppkEmployer),
      employerExtra: 0,
    },
    pit: round2(n(e.pit_tax)),
    health: round2(n(e.health_insurance)),
    costs: round2(n(e.costs_amount)),
    reduction: round2(n(bd?.reduction)),
    net,
    bank,
    cash: round2(net - bank),
  }
}

const personName = (emp: SummaryEmployeeInput | undefined, e: SummaryEntryInput) => {
  const ln = (emp?.last_name ?? '').trim()
  const fn = (emp?.first_name ?? '').trim()
  if (ln || fn) return `${ln} ${fn}`.trim()
  const fromDetails = String((e.details as { name?: string } | null)?.name ?? '').trim()
  return fromDetails || 'Pracownik'
}

export function buildPayrollSummary(input: {
  entries: SummaryEntryInput[]
  lists: SummaryListInput[]
  employees: SummaryEmployeeInput[]
  contracts: SummaryContractInput[]
}): PayrollSummary {
  const listBy = new Map(input.lists.map(l => [l.id, l]))
  const empBy = new Map(input.employees.map(e => [e.id, e]))
  const conBy = new Map(input.contracts.map(c => [c.id, c]))
  const listOrder = new Map(input.lists.map((l, i) => [l.id, i]))

  const byPerson = new Map<string, { name: string; items: { item: SummaryItem; order: number }[] }>()
  for (const e of input.entries) {
    const emp = empBy.get(e.employee_id)
    const p = byPerson.get(e.employee_id) ?? { name: personName(emp, e), items: [] }
    p.items.push({
      item: itemOf(e, listBy.get(e.payroll_list_id), e.contract_id ? conBy.get(e.contract_id) : undefined, emp),
      order: listOrder.get(e.payroll_list_id) ?? 0,
    })
    byPerson.set(e.employee_id, p)
  }

  const people: SummaryPerson[] = [...byPerson.values()]
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
    .map((p, i) => {
      const items = p.items.sort((a, b) => a.order - b.order).map(x => x.item)
      const s = (k: 'taxable' | 'nontaxable' | 'net' | 'bank' | 'cash') => round2(items.reduce((a, x) => a + x[k], 0))
      return {
        lp: i + 1,
        name: p.name,
        items,
        taxable: s('taxable'),
        nontaxable: s('nontaxable'),
        net: s('net'),
        bank: s('bank'),
        cash: s('cash'),
      }
    })

  const all = people.flatMap(p => p.items)
  const sum = (f: (x: SummaryItem) => number) => round2(all.reduce((a, x) => a + f(x), 0))
  const benefitsTaxable = sum(x => x.benefits)
  const taxable = sum(x => x.taxable)
  const nontaxable = sum(x => x.nontaxable)
  const net = sum(x => x.net)
  const totals: SummaryTotals = {
    wages: { taxable: round2(taxable - benefitsTaxable), nontaxable },
    benefits: { taxable: benefitsTaxable, nontaxable: 0 },
    taxable,
    nontaxable,
    employee: {
      e: sum(x => x.employee.e),
      r: sum(x => x.employee.r),
      c: sum(x => x.employee.c),
      sum: sum(x => x.employee.sum),
    },
    payer: {
      e: sum(x => x.payer.e),
      r: sum(x => x.payer.r),
      w: sum(x => x.payer.w),
      fp: sum(x => x.payer.fp),
      fgsp: sum(x => x.payer.fgsp),
      fep: sum(x => x.payer.fep),
      sum: sum(x => x.payer.sum),
    },
    ppk: {
      employeeBasic: sum(x => x.ppk.employeeBasic),
      employeeExtra: sum(x => x.ppk.employeeExtra),
      employerBasic: sum(x => x.ppk.employerBasic),
      employerExtra: sum(x => x.ppk.employerExtra),
    },
    pit: sum(x => x.pit),
    health: sum(x => x.health),
    costs: sum(x => x.costs),
    reduction: sum(x => x.reduction),
    net,
    bank: sum(x => x.bank),
    cash: sum(x => x.cash),
    people: people.length,
    items: all.length,
    words: amountWordsPln(net),
    notDetailed: all.filter(x => !x.detailed).length,
  }
  return { people, totals }
}

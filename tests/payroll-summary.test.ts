import { describe, expect, it } from 'vitest'
import { calculatePayroll, type PayrollContractInput, type PayrollEmployeeInput } from '@/lib/hr/payroll-engine'
import { amountWordsPln, buildPayrollSummary, rateLabel, type SummaryEntryInput } from '@/lib/hr/payroll-summary'
import { buildSummarySheet } from '@/lib/hr/payroll-summary-sheet'
import { buildXlsx, colName } from '@/lib/export/xlsx-write'
import { readXlsx } from '@/lib/import/xlsx'

const emp = (x: Partial<PayrollEmployeeInput> = {}): PayrollEmployeeInput => ({
  id: 'e1',
  name: 'Test',
  birthDate: '1980-05-10',
  pesel: null,
  pit2: true,
  ppk: false,
  elevatedCosts: false,
  youthRelief: true,
  student: false,
  voluntarySickness: true,
  fpRelief: false,
  ...x,
})
const con = (x: Partial<PayrollContractInput> = {}): PayrollContractInput => ({
  id: 'c1',
  type: 'employment_contract',
  salary: 5000,
  salaryType: 'monthly',
  hoursPerWeek: 40,
  startDate: '2020-01-01',
  endDate: null,
  ...x,
})
const ytd0 = { socialBase: 0, taxBase: 0, youthExempt: 0 }

function entryFrom(
  id: string,
  listId: string,
  employeeId: string,
  contractId: string,
  r: ReturnType<typeof calculatePayroll>,
): SummaryEntryInput {
  return {
    id,
    payroll_list_id: listId,
    employee_id: employeeId,
    contract_id: contractId,
    contract_type: r.contractType,
    gross_salary: Math.round((r.salary - r.bonus) * 100) / 100,
    bonuses: r.bonus,
    zus_employee: r.socialEmployee,
    zus_employer: r.employerCost,
    zus_ppk: r.ppkEmployee,
    pit_tax: r.pit,
    health_insurance: r.health,
    net_salary: r.net,
    costs_amount: r.costs,
    details: { ...r },
  }
}

describe('naliczanie – rozbicie składek do listy zbiorczej', () => {
  it('E, R, C pracownika i E, R, W, FP, FGŚP płatnika sumują się do kwot z listy', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp({ ppk: true }),
      contract: con(),
      absences: [],
      ytd: ytd0,
      bonus: 500,
    })
    const e = r.breakdown.employee
    const p = r.breakdown.employer
    expect(e).toEqual({ pension: 536.8, disability: 82.5, sickness: 134.75 })
    expect(Math.round((e.pension + e.disability + e.sickness) * 100) / 100).toBe(r.socialEmployee)
    expect(p.pension).toBe(536.8)
    expect(p.disability).toBe(357.5)
    expect(p.fp).toBe(134.75)
    expect(p.fgsp).toBe(5.5)
    expect(p.fep).toBe(0)
    expect(Math.round((p.pension + p.disability + p.accident + p.fp + p.fgsp + r.ppkEmployer) * 100) / 100).toBe(
      r.employerCost,
    )
    expect(r.breakdown.reduction).toBe(300)
  })
  it('zlecenie bez PIT-2: bez kwoty zmniejszającej', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp({ pit2: false }),
      contract: con({ type: 'civil_law', salary: 3000 }),
      absences: [],
      ytd: ytd0,
    })
    expect(r.breakdown.reduction).toBe(0)
    expect(r.breakdown.employee.sickness).toBe(73.5)
  })
})

describe('lista płac zbiorcza', () => {
  const a1 = calculatePayroll({
    month: '2026-11',
    employee: emp(),
    contract: con({ salary: 8898 }),
    absences: [],
    ytd: ytd0,
    bonus: 2463,
  })
  const a2 = calculatePayroll({
    month: '2026-11',
    employee: emp(),
    contract: con({ id: 'c2', type: 'civil_law', salary: 800 }),
    absences: [],
    ytd: ytd0,
  })
  const b1 = calculatePayroll({
    month: '2026-11',
    employee: emp({ id: 'e2' }),
    contract: con({ id: 'c3', salary: 6000 }),
    absences: [],
    ytd: ytd0,
  })
  const s = buildPayrollSummary({
    lists: [
      { id: 'L1', name: 'Lista płac 11/2026' },
      { id: 'L2', name: 'Umowy zlecenia 11/2026' },
    ],
    entries: [
      entryFrom('x2', 'L2', 'e1', 'c2', a2),
      entryFrom('x3', 'L1', 'e2', 'c3', b1),
      entryFrom('x1', 'L1', 'e1', 'c1', a1),
    ],
    employees: [
      { id: 'e1', first_name: 'Anna', last_name: 'Zielińska', bank_account: '12 1020 0000 0000 0000 0000 0000' },
      { id: 'e2', first_name: 'Bartosz', last_name: 'Adamczyk', bank_account: null },
    ],
    contracts: [
      { id: 'c1', contract_number: 'E/11/2026', salary_gross: 8898, salary_type: 'monthly' },
      { id: 'c2', contract_number: 'U/2026/04', salary_gross: 800, salary_type: 'monthly' },
    ],
  })

  it('osoby alfabetycznie po nazwisku, pozycje wg kolejności list', () => {
    expect(s.people.map(p => p.name)).toEqual(['Adamczyk Bartosz', 'Zielińska Anna'])
    expect(s.people[1].lp).toBe(2)
    expect(s.people[1].items.map(i => i.contractNumber)).toEqual(['E/11/2026', 'U/2026/04'])
    expect(s.people[1].items[0].rate).toBe('8 898,00 PLN / mies.')
    expect(s.people[1].items[0].elements.map(e => e.label)).toEqual(['Wynagrodzenie zasadnicze', 'Premia i dodatki'])
    expect(s.people[1].items[1].elements[0].label).toBe('Umowa zlecenie')
  })
  it('przelew dla osoby z numerem konta, gotówka bez konta', () => {
    expect(s.people[1].bank).toBe(Math.round((a1.net + a2.net) * 100) / 100)
    expect(s.people[1].cash).toBe(0)
    expect(s.people[0].cash).toBe(b1.net)
  })
  it('sumy całej listy zgadzają się z naliczeniem', () => {
    const t = s.totals
    expect(t.items).toBe(3)
    expect(t.taxable).toBe(Math.round((a1.gross + a2.gross + b1.gross) * 100) / 100)
    expect(t.net).toBe(Math.round((a1.net + a2.net + b1.net) * 100) / 100)
    expect(t.employee.sum).toBe(Math.round((a1.socialEmployee + a2.socialEmployee + b1.socialEmployee) * 100) / 100)
    expect(t.pit).toBe(a1.pit + a2.pit + b1.pit)
    expect(t.notDetailed).toBe(0)
    expect(t.bank + t.cash).toBeCloseTo(t.net, 2)
  })
  it('lista bez rozbicia (wgrana od księgowej): tylko sumy, PPK pracodawcy nie w składkach', () => {
    const r = buildPayrollSummary({
      lists: [{ id: 'L', name: 'LP' }],
      entries: [
        {
          id: 'z',
          payroll_list_id: 'L',
          employee_id: 'e',
          contract_id: null,
          contract_type: 'employment_contract',
          gross_salary: 5000,
          bonuses: 0,
          zus_employee: 685.5,
          zus_employer: 1024,
          zus_ppk: 0,
          pit_tax: 188,
          health_insurance: 388.31,
          net_salary: 3738.19,
          costs_amount: 250,
          details: null,
        },
      ],
      employees: [],
      contracts: [],
    })
    expect(r.totals.notDetailed).toBe(1)
    expect(r.people[0].items[0].employee).toEqual({ e: 0, r: 0, c: 0, sum: 685.5 })
    expect(r.people[0].items[0].payer.sum).toBe(1024)
    expect(r.people[0].name).toBe('Pracownik')
  })
  it('kwota słownie', () => {
    expect(amountWordsPln(1780161.03)).toBe('milion siedemset osiemdziesiąt tysięcy sto sześćdziesiąt jeden PLN 03/100')
    expect(rateLabel({ id: 'x', salary_gross: 35.5, salary_type: 'hourly' })).toBe('35,50 PLN / godz.')
  })
  it('wydruk i Excel: ten sam układ, plik .xlsx czyta się z powrotem', () => {
    const rows = buildSummarySheet(s, {
      company: 'Firma Test',
      addressLines: ['ul. Prosta 1', '00-001 Warszawa'],
      regon: '123',
      nip: '5250000000',
      periodLabel: 'listopad 2026',
      listNames: ['Lista płac 11/2026'],
      printedAt: '11.12.2026',
    })
    expect(rows.find(r => r.kind === 'title')?.cells[0]).toEqual({ v: 'Lista płac zbiorcza', bold: true })
    expect(rows.filter(r => r.kind === 'item-first')).toHaveLength(3)
    expect(rows.filter(r => r.kind === 'person-sum')).toHaveLength(3) // tylko osoba z 2 umowami
    expect(rows.some(r => String((r.cells[1] as { v?: string })?.v ?? r.cells[1]).startsWith('Słownie:'))).toBe(true)
    const back = readXlsx(buildXlsx({ name: 'Lista płac zbiorcza', rows: rows.map(r => r.cells) }))
    expect(String(back[0][0])).toBe('Firma Test')
    expect(back.flat().map(String)).toContain('Adamczyk Bartosz')
    expect(colName(0)).toBe('A')
    expect(colName(27)).toBe('AB')
  })
})

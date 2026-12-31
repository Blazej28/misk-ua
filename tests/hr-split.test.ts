import { describe, expect, it } from 'vitest'
import {
  accountantHrMode,
  canSeePayrollLists,
  splitMembers,
  togglePermission,
  withAccountantHrMode,
} from '@/lib/hr-split'
import { canView, effectivePermissions, cleanPermissions } from '@/lib/team'
import { payrollGlLines, payrollViewCsv, payrollViewEntry, payrollViewTotals } from '@/lib/hr/payroll-view'

describe('Kadry i księgowość – podział między biura', () => {
  it('księgowa: pełne kadry / tylko listy płac / bez kadr', () => {
    const base = effectivePermissions('accountant', null)
    expect(accountantHrMode(base)).toBe('full')
    const payroll = withAccountantHrMode(base, 'payroll')
    expect(payroll).not.toContain('hr')
    expect(accountantHrMode(payroll)).toBe('payroll')
    expect(canSeePayrollLists(payroll)).toBe(true)
    // sam podgląd list płac nie otwiera modułu Kadry (serwer wymaga 'hr')
    expect(canView('accountant', payroll, 'hr')).toBe(false)
    const none = withAccountantHrMode(payroll, 'none')
    expect(accountantHrMode(none)).toBe('none')
    expect(canSeePayrollLists(none)).toBe(false)
    // pozostałe uprawnienia księgowej zostają
    expect(none).toEqual(base.filter(p => p !== 'hr'))
  })

  it('nowe uprawnienie przechodzi przez zapis (cleanPermissions)', () => {
    expect(cleanPermissions(['payroll_view', 'xyz'])).toEqual(['payroll_view'])
  })

  it('kadrowa: domyślnie tylko kadry, bez księgowości; dokumenty po włączeniu', () => {
    const hr = effectivePermissions('hr', null)
    expect(canView('hr', hr, 'hr')).toBe(true)
    expect(canView('hr', hr, 'accounting')).toBe(false)
    expect(canView('hr', hr, 'documents')).toBe(false)
    expect(canView('hr', hr, 'team')).toBe(false)
    const withDocs = togglePermission(hr, 'documents', true)
    expect(canView('hr', withDocs, 'documents')).toBe(true)
    expect(canView('hr', withDocs, 'finance')).toBe(false)
    expect(togglePermission(withDocs, 'documents', false)).toEqual(hr)
  })

  it('podpowiedzi dla właściciela', () => {
    const acc = { id: '1', name: 'Anna', role: 'accountant', permissions: ['documents', 'hr'] }
    const hr = { id: '2', name: 'Kasia', role: 'hr', permissions: ['hr'] }
    expect(splitMembers([acc]).conflict).toBe(false)
    expect(splitMembers([acc, hr]).conflict).toBe(true)
    expect(splitMembers([{ ...acc, permissions: ['documents'] }, hr]).noPayroll).toBe(true)
    expect(splitMembers([{ ...acc, permissions: ['payroll_view'] }, hr])).toMatchObject({
      conflict: false,
      noPayroll: false,
    })
  })
})

describe('Listy płac od kadr', () => {
  const names = new Map([['e1', 'Jan Kowalski']])
  const e = payrollViewEntry(
    {
      payroll_list_id: 'l',
      employee_id: 'e1',
      contract_type: 'employment_contract',
      gross_salary: '5000',
      bonuses: 500,
      other_earnings: null,
      zus_employee: '753.95',
      zus_employer: 1123.54,
      zus_ppk: 0,
      health_insurance: '427.16',
      pit_tax: '320',
      net_salary: '3998.89',
    },
    names,
  )
  it('sumy do księgowania', () => {
    expect(e).toMatchObject({ name: 'Jan Kowalski', contract: 'umowa o pracę', gross: 5500, net: 3998.89 })
    const t = payrollViewTotals([e, e])
    expect(t.gross).toBe(11000)
    expect(t.zusToPay).toBe(4609.3)
    expect(t.employerCost).toBe(13247.08)
  })
  it('CSV z wierszem RAZEM', () => {
    const csv = payrollViewCsv('Lista 12/2026', [e])
    expect(csv.split('\r\n')).toHaveLength(3)
    expect(csv).toContain('"RAZEM"')
    expect(csv).toContain('5500,00')
  })
  it('„Zaksięguj”: dekret bilansuje się, a na 231 zostaje kwota do wypłaty', () => {
    const ppkEntry = { ...e, ppk: 100, net: round(e.net - 100) }
    const t = payrollViewTotals([e, ppkEntry])
    const lines = payrollGlLines(t, 'LP 12/2026')
    const side = (s: 'Wn' | 'Ma') => round(lines.filter(l => l.side === s).reduce((a, l) => a + l.amount, 0))
    expect(side('Wn')).toBe(side('Ma'))
    const acc = (n: string, s: 'Wn' | 'Ma') =>
      round(lines.filter(l => l.account_number === n && l.side === s).reduce((a, l) => a + l.amount, 0))
    expect(acc('404', 'Wn')).toBe(11000)
    expect(acc('405', 'Wn')).toBe(t.zusEmployer)
    expect(acc('225', 'Ma')).toBe(640)
    expect(acc('234', 'Ma')).toBe(100)
    // saldo 231 (Ma − Wn) = brutto − ZUS prac. − zdrowotna − PIT − PPK
    expect(round(acc('231', 'Ma') - acc('231', 'Wn'))).toBe(round(t.gross - t.zusEmployee - t.health - t.pit - t.ppk))
    expect(lines.every(l => l.amount > 0)).toBe(true)
  })
})

const round = (n: number) => Math.round(n * 100) / 100

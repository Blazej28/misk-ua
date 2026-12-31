import { describe, expect, it } from 'vitest'
import {
  looksLikePayroll,
  parsePayrollLines,
  payrollListName,
  payrollPeriod,
  personKey,
  splitPersonName,
} from '@/lib/hr/accountant-payroll'

describe('lista płac / rachunków od księgowej', () => {
  it('czyta listę rachunków (InsERT nexo)', () => {
    const r = parsePayrollLines(
      [
        'H|LR|KUPCY SPOLKA Z OGRANICZONA ODPOWIEDZIALNOSCIA|123-456-32-18|LR 1/11/2026|"Umowy zlecenia"|listopad-2026|',
        'P|TESTOWY ADAM|UZ|2512.00|0.00|200.62|0.00|0.00|2028.53|2028.53|429.55|1/12/2026|2026-12-10',
        'P|PRZYKLAD JAN|UZ|5 024,00|565.70|401.25|300.00|891.66|3929.05|3929.05|982.28|4/12/2026|2026-12-10',
        'S|7536.00|5957.58',
      ].join('\n'),
    )
    expect(r.isPayroll).toBe(true)
    expect(r.kind).toBe('LR')
    expect(r.nip).toBe('1234563218')
    expect(r.period).toBe('2026-11')
    expect(r.title).toBe('Umowy zlecenia')
    expect(r.people).toHaveLength(2)
    expect(r.people[1]).toMatchObject({
      contract: 'civil_law',
      gross: 5024,
      zusEmployee: 565.7,
      pit: 300,
      toPay: 3929.05,
      billNumber: '4/12/2026',
      billDate: '2026-12-10',
    })
    expect(r.warnings).toEqual([])
  })

  it('lista płac: umowy o pracę, data wypłaty i ostrzeżenie o sumie', () => {
    const r = parsePayrollLines(
      'H|LP|Kupcy|1234563218|LP 1/11/2026|Administracja|11/2026|2026-12-10\nP|NOWICKI JAN|UP|4806.00|658.91|373.24|168.00|250.00|3605.85|3605.85|1004.39||\nS|9612.00|7211.70',
    )
    expect(r.kind).toBe('LP')
    expect(r.paymentDate).toBe('2026-12-10')
    expect(r.people[0].contract).toBe('employment_contract')
    expect(r.warnings[0]).toMatch(/Razem/)
  })

  it('X = to nie dokument płacowy', () => {
    expect(parsePayrollLines('X').isPayroll).toBe(false)
    expect(parsePayrollLines('').isPayroll).toBe(false)
  })

  it('pomocnicze', () => {
    expect(payrollPeriod('listopad-2026')).toBe('2026-11')
    expect(payrollPeriod('za 09/2026')).toBe('2026-09')
    expect(splitPersonName('KORNIEICHUK VIKTOR')).toEqual({ first_name: 'Viktor', last_name: 'Kornieichuk' })
    expect(personKey('Viktor Kornieichuk')).toBe(personKey('KORNIEICHUK  VIKTOR'))
    expect(payrollListName({ kind: 'LP', number: 'LP 1/11/2026', title: 'Administracja', period: '2026-11' })).toBe(
      'Lista płac LP 1/11/2026 „Administracja” (od księgowej)',
    )
    expect(looksLikePayroll(['listapłaac.pdf'])).toBe(true)
    expect(looksLikePayroll(['Lista rachunków LR 1_11_2026.pdf'])).toBe(true)
    expect(looksLikePayroll(['faktura FV 12.pdf'])).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { billLines, canSeeCosts, isBillable, parseHours, timeTotals, type TimeEntry } from '@/lib/job-time/core'
import { moduleForPath } from '@/lib/modules'

const e = (x: Partial<TimeEntry>): TimeEntry => ({
  id: 'x',
  worker: 'Jan',
  work_date: '2026-12-01',
  hours: 1,
  description: null,
  project_id: null,
  service_order_id: null,
  cost_rate: 50,
  bill_rate: 150,
  invoice_id: null,
  service_line_id: null,
  ...x,
})

describe('czas pracy na zleceniach', () => {
  it('odczyt godzin wpisanych różnie', () => {
    expect(['2,5', '2.5', '2:30', '2h 30', '2h', '8 godz.', '2,5h', '2,5 godz.', '8 godzin'].map(parseHours)).toEqual([
      2.5, 2.5, 2.5, 2.5, 2, 8, 2.5, 2.5, 8,
    ])
    expect(['', '0', '25', '2:75', 'dwie', '-1'].map(parseHours)).toEqual([null, null, null, null, null, null])
  })
  it('koszt godziny widzi właściciel, administrator i księgowa, reszta ról nie', () => {
    const sees = (role: string | null, isSuperAdmin = false) => canSeeCosts({ role, isSuperAdmin })
    expect(['company_owner', 'company_admin', 'accountant'].map(r => sees(r))).toEqual([true, true, true])
    expect(['invoicer', 'viewer', 'hr', 'employee', null].map(r => sees(r))).toEqual(Array(5).fill(false))
    expect(sees(null, true)).toBe(true)
  })
  it('sumy: koszt, wartość i to, co jeszcze do rozliczenia', () => {
    const list = [e({ hours: 2.5 }), e({ hours: 1, invoice_id: 'f' }), e({ hours: 3, bill_rate: null })]
    expect(timeTotals(list)).toEqual({ hours: 6.5, cost: 325, value: 525, toBill: 375 })
    expect(list.map(isBillable)).toEqual([true, false, false])
  })
  it('faktura: jedna pozycja na projekt i stawkę, bez godzin już rozliczonych', () => {
    const lines = billLines(
      [
        e({ hours: 2, project_id: 'a' }),
        e({ hours: 1.5, project_id: 'a', worker: 'Anna' }),
        e({ hours: 1, project_id: 'a', bill_rate: 200 }),
        e({ hours: 4, project_id: 'a', invoice_id: 'f' }),
      ],
      x => (x.project_id ? 'Strona www' : ''),
    )
    expect(lines).toEqual([
      { name: 'Robocizna: Strona www', quantity: 3.5, unit_price: 150 },
      { name: 'Robocizna: Strona www', quantity: 1, unit_price: 200 },
    ])
  })
  it('moduł po adresie', () => expect(moduleForPath('/czas-zlecen')).toBe('job_time'))
})

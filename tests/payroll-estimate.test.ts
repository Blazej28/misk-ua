import { describe, expect, it } from 'vitest'
import { estimatePayrollDue } from '@/lib/hr/payroll-estimate'

const list = (id: string, payment_date: string, status = 'approved_by_accountant') => ({
  id,
  name: id,
  payment_date,
  pay_period_end: '2026-11-30',
  status,
  entries: [
    { pit_tax: '168.00', zus_employee: '658.91', health_insurance: '373.24', zus_employer: '1021.07' },
    { pit_tax: 300, zus_employee: 565.7, health_insurance: 401.25, zus_employer: 990.21 },
  ],
})

describe('szacunek PIT-4 i ZUS z list płac', () => {
  it('sumuje listy wypłacone w miesiącu, terminy z miesiąca wypłaty', () => {
    const r = estimatePayrollDue([list('LP', '2026-12-10'), list('LR', '2026-12-10')], {
      legalForm: 'spolka_zoo',
      known: new Set(),
      since: '2026-12-07',
    })
    expect(r).toEqual([
      {
        id: 'est-2026-12|ZUS',
        tax_type: 'ZUS',
        month: '2026-12',
        amount: 8020.76,
        due_date: '2027-01-15',
        lists: ['LP', 'LR'],
      },
      {
        id: 'est-2026-12|PIT4',
        tax_type: 'PIT4',
        month: '2026-12',
        amount: 936,
        due_date: '2027-01-20',
        lists: ['LP', 'LR'],
      },
    ])
  })

  it('pomija kwoty już przesłane przez księgową, projekty list i stare terminy', () => {
    const r = estimatePayrollDue(
      [list('LP', '2026-12-10'), list('X', '2026-12-10', 'draft'), list('old', '2026-09-10')],
      { legalForm: 'jdg', known: new Set(['2026-12|PIT4']), since: '2026-12-07' },
    )
    expect(r.map(x => `${x.tax_type} ${x.due_date} ${x.lists}`)).toEqual(['ZUS 2027-01-20 LP'])
  })

  it('dolicza rachunki z list obecności', () => {
    const r = estimatePayrollDue([list('LP', '2026-12-10')], {
      legalForm: 'spolka_zoo',
      known: new Set(),
      since: '2026-12-07',
      bills: [{ month: '2026-12', label: 'rachunki z list obecności (19 os.)', pit: 1280, zus: 26419.63 }],
    })
    expect(r.map(x => `${x.tax_type} ${x.amount} ${x.lists.length}`)).toEqual(['ZUS 30430.01 2', 'PIT4 1748 2'])
  })
})

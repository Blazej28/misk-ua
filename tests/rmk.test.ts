import { describe, expect, it } from 'vitest'
import { rmkEntries, rmkInstallment, rmkStatus, type Prepayment } from '@/lib/gl/rmk'
import { validateEntry } from '@/lib/gl/auto'

const p: Prepayment = {
  id: 'abcdef-1234',
  name: 'Ubezpieczenie OC',
  doc_number: 'FV/9',
  cost_account: '402',
  rmk_account: '640',
  amount: 1000,
  start_month: '2026-11',
  months: 3,
  transfer: true,
}

describe('RMK – rozliczenie kosztów w czasie', () => {
  it('raty równe, ostatnia wyrównuje grosze', () => {
    expect(rmkInstallment(p, '2026-10')).toBe(0)
    expect(rmkInstallment(p, '2026-11')).toBe(333.33)
    expect(rmkInstallment(p, '2026-12')).toBe(333.33)
    expect(rmkInstallment(p, '2027-01')).toBe(333.34)
    expect(rmkInstallment(p, '2027-02')).toBe(0)
  })
  it('stan na koniec miesiąca', () => {
    expect(rmkStatus(p, '2026-12')).toEqual({
      installments: 2,
      settled: 666.66,
      remaining: 333.34,
      endMonth: '2027-01',
    })
    expect(rmkStatus(p, '2028-01').remaining).toBe(0)
  })
  it('pierwszy miesiąc: przeniesienie na 640 i rata; dowody się bilansują', () => {
    const e = rmkEntries([p], '2026-11')
    expect(e).toHaveLength(2)
    expect(e[0].source_key).toBe('rmk:abcdef-1234:start')
    expect(e[0].lines[0]).toMatchObject({ account_number: '640', side: 'Wn', amount: 1000 })
    expect(e[1]).toMatchObject({ booking_date: '2026-11-30', source_key: 'rmk:abcdef-1234:2026-11' })
    expect(e[1].lines[0]).toMatchObject({ account_number: '402', side: 'Wn', amount: 333.33 })
    for (const x of e) expect(validateEntry(x)).toBeNull()
    expect(rmkEntries([p], '2027-01')).toHaveLength(1)
    expect(rmkEntries([{ ...p, transfer: false }], '2026-11')).toHaveLength(1)
  })
})

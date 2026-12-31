import { describe, expect, it } from 'vitest'
import { earlierListsInTaxYear, payrollSettleDate } from '@/lib/hr/payroll-tax-year'

// (A3, potwierdzone 16.12.2026): płace za 12.2026 wypłacone w 01.2027 liczą się do 2027 r.
// (PIT: art. 11 ust. 1 – przychód otrzymany; ZUS i 30-krotność: data wypłaty).

const L = (id: string, start: string, end: string, pay: string | null) => ({
  id,
  pay_period_start: start,
  pay_period_end: end,
  payment_date: pay,
})

describe('rok podatkowy listy płac wg daty wypłaty', () => {
  it('data wypłaty, a bez niej koniec okresu', () => {
    expect(payrollSettleDate(L('a', '2026-12-01', '2026-12-31', '2027-01-08'))).toBe('2027-01-08')
    expect(payrollSettleDate(L('a', '2026-12-01', '2026-12-31', null))).toBe('2026-12-31')
  })

  it('lista za 12.2026 wypłacona 8.01.2027 nie zalicza list z 2026 do sum narastających', () => {
    const lists = [
      L('lis', '2026-11-01', '2026-11-30', '2026-12-10'),
      L('gru-wcz', '2026-11-01', '2026-11-30', '2026-11-30'),
    ]
    const cur = L('gru', '2026-12-01', '2026-12-31', '2027-01-08')
    expect(earlierListsInTaxYear(lists, cur, '2027')).toEqual([])
  })

  it('lista za 01.2027 wypłacona 10.02.2027 liczy listę za 12.2026 wypłaconą w styczniu 2027', () => {
    const lists = [
      L('gru', '2026-12-01', '2026-12-31', '2027-01-08'),
      L('lis', '2026-11-01', '2026-11-30', '2026-12-10'),
    ]
    const cur = L('sty', '2027-01-01', '2027-01-31', '2027-02-10')
    expect(earlierListsInTaxYear(lists, cur, '2027')).toEqual(['gru'])
  })

  it('wypłata w tym samym roku jak dotąd: wcześniejsze wypłaty tego roku', () => {
    const lists = [
      L('mar', '2026-03-01', '2026-03-31', '2026-04-10'),
      L('kwi', '2026-04-01', '2026-04-30', '2026-05-10'),
      L('cze', '2026-06-01', '2026-06-30', '2026-07-10'),
    ]
    const cur = L('maj', '2026-05-01', '2026-05-31', '2026-06-10')
    expect(earlierListsInTaxYear(lists, cur, '2026')).toEqual(['mar', 'kwi'])
  })

  it('ta sama data wypłaty: wcześniejszy okres pracy liczy się pierwszy', () => {
    const lists = [
      L('dodatkowa', '2026-04-01', '2026-04-30', '2026-05-10'),
      L('pozniejsza', '2026-06-01', '2026-06-30', '2026-05-10'),
    ]
    const cur = L('maj', '2026-05-01', '2026-05-31', '2026-05-10')
    expect(earlierListsInTaxYear(lists, cur, '2026')).toEqual(['dodatkowa'])
  })
})

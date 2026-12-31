import { describe, expect, it } from 'vitest'
import { DEFAULT_CHART } from '@/lib/gl/chart'
import {
  accountFitsType,
  bookingAccountOptions,
  defaultBookingAccount,
  isAccountNumber,
  kpirCategoryForAccount,
} from '@/lib/gl/booking-accounts'
import { applyRules, type Proposal } from '@/lib/gl/posting-rules'

const chart = DEFAULT_CHART.map(a => ({ number: a.number, name: a.name }))

describe('konta w „Zaksięguj fakturę” (pełna księgowość)', () => {
  it('koszty: zespół 4 i konta zakupu, bez rozrachunków i przychodów', () => {
    const cost = bookingAccountOptions(chart, 'cost').map(a => a.number)
    expect(cost).toEqual(expect.arrayContaining(['400', '401', '402', '403', '404', '405', '409', '330', '080', '761']))
    expect(cost).not.toContain('202')
    expect(cost).not.toContain('700')
    expect(cost).not.toContain('221')
  })

  it('przychody: zespół 7 i 840, bez kont kosztowych zespołu 7', () => {
    const rev = bookingAccountOptions(chart, 'revenue').map(a => a.number)
    expect(rev).toEqual(['700', '730', '750', '760', '840'])
  })

  it('analityki zastępują syntetykę', () => {
    const list = bookingAccountOptions(
      [
        { number: '402', name: 'Usługi obce' },
        { number: '402-1', name: 'Usługi budowlane' },
        { number: '402-2', name: 'Usługi IT' },
        { number: '401', name: 'Zużycie materiałów' },
      ],
      'cost',
    ).map(a => a.number)
    expect(list).toEqual(['401', '402-1', '402-2'])
  })

  it('konto domyślne wg kategorii KPiR, analityka gdy brak syntetyki', () => {
    const opts = bookingAccountOptions(chart, 'cost')
    expect(defaultBookingAccount(opts, 'cost')).toBe('402')
    expect(defaultBookingAccount(opts, 'cost', 'goods')).toBe('731')
    expect(defaultBookingAccount([{ number: '402-1', name: 'x' }], 'cost')).toBe('402-1')
    expect(defaultBookingAccount(bookingAccountOptions(chart, 'revenue'), 'revenue')).toBe('700')
  })

  it('walidacja i kategoria KPiR z konta', () => {
    expect(isAccountNumber('402')).toBe(true)
    expect(isAccountNumber('402-1-3')).toBe(true)
    expect(isAccountNumber('abc')).toBe(false)
    expect(accountFitsType('402-1', 'cost')).toBe(true)
    expect(accountFitsType('202', 'cost')).toBe(false)
    expect(accountFitsType('700', 'revenue')).toBe(true)
    expect(accountFitsType('761', 'revenue')).toBe(false)
    expect(kpirCategoryForAccount('330', 'cost')).toBe('goods')
    expect(kpirCategoryForAccount('404', 'cost')).toBe('salaries')
    expect(kpirCategoryForAccount('080', 'cost')).toBe('fixed_asset')
    expect(kpirCategoryForAccount('402-1', 'cost')).toBe('other_expenses')
    expect(kpirCategoryForAccount('700', 'revenue')).toBe('sales')
    expect(kpirCategoryForAccount('760', 'revenue')).toBe('other_revenue')
  })

  it('konto wybrane przy księgowaniu nie jest podmieniane zapamiętaną regułą dostawcy', () => {
    const p: Proposal = {
      journal: 'ZAK',
      doc_number: 'FV/1',
      doc_date: '2026-03-01',
      booking_date: '2026-03-01',
      description: 'Zakup',
      counterparty_nip: '5260250274',
      source_key: 'ksefz:a',
      ai_confidence: 95,
      ai_reason: 'Konto 401 wybrane przy księgowaniu faktury',
      lines: [
        { account_number: '401', side: 'Wn', amount: 100 },
        { account_number: '202', side: 'Ma', amount: 100 },
      ],
    }
    const [out] = applyRules([p], [{ kind: 'purchase', match_key: '5260250274', account_number: '409', hits: 3 }])
    expect(out.lines[0].account_number).toBe('401')
    expect(out.ai_confidence).toBe(95)
  })
})

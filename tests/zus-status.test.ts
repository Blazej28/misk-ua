import { describe, expect, it } from 'vitest'
import { balanceSummary, parseAmount, zusDueDay, zusMonthState } from '@/lib/zus/status'
import { toBalanceRead } from '@/lib/zus/balance-ai'
import { deadlinesFor } from '@/lib/tax/deadlines'

describe('ZUS klientów: termin', () => {
  it('15. dla osób prawnych, 20. dla pozostałych', () => {
    expect(zusDueDay('spolka_zoo')).toBe(15)
    expect(zusDueDay('spolka_akcyjna')).toBe(15)
    expect(zusDueDay('prosta_spolka_akcyjna')).toBe(15)
    expect(zusDueDay('jdg')).toBe(20)
    expect(zusDueDay('spolka_jawna')).toBe(20)
    expect(zusDueDay('spolka_cywilna')).toBe(20)
    expect(zusDueDay(null)).toBe(20)
  })
  it('UA: ЄСВ ФОП за себе do 20. po kwartale, spółka bez pracowników nie płaci', () => {
    const base = { id: 'a', name: 'A', tax_form: null, vat_payer: false, hasEmployees: false, citQuarterly: false }
    const esv = (legal_form: string) =>
      deadlinesFor({ ...base, legal_form }, '2027-01-01', '2027-01-31').filter(d => d.code === 'ЄСВ')
    expect(esv('jdg').map(d => [d.nominal, d.period])).toEqual([['2027-01-20', '4 кв. 2026']])
    expect(esv('spolka_zoo')).toEqual([])
  })
})

describe('ZUS klientów: stan miesiąca', () => {
  const o = { amount: 1800, paid_amount: 0, due_date: '2026-12-20', sent_at: null as string | null, status: 'pending' }
  it('kolejne kroki', () => {
    expect(zusMonthState([], false, '2026-12-10')).toBe('none')
    expect(zusMonthState([o], false, '2026-12-10')).toBe('to_declare')
    expect(zusMonthState([o], true, '2026-12-10')).toBe('to_client')
    expect(zusMonthState([{ ...o, sent_at: '2026-12-05' }], true, '2026-12-10')).toBe('waiting')
    expect(zusMonthState([{ ...o, sent_at: '2026-12-05', client_paid_at: '2026-12-12' }], true, '2026-12-21')).toBe(
      'client_paid',
    )
    expect(zusMonthState([{ ...o, sent_at: '2026-12-05' }], true, '2026-12-21')).toBe('overdue')
    expect(zusMonthState([{ ...o, paid_amount: 1800 }], false, '2026-12-21')).toBe('paid')
  })
  it('po terminie wygrywa z brakiem deklaracji', () => {
    expect(zusMonthState([o], false, '2026-12-21')).toBe('overdue')
  })
})

describe('ZUS klientów: saldo', () => {
  it('zaległość, nadpłata, rozliczone, stary odczyt', () => {
    expect(balanceSummary(null, '2026-12-03')).toEqual({ kind: 'none', amount: 0, stale: true })
    expect(balanceSummary({ as_of: '2026-12-01', arrears: 512.4, overpayment: 0 }, '2026-12-03')).toEqual({
      kind: 'arrears',
      amount: 512.4,
      stale: false,
    })
    expect(balanceSummary({ as_of: '2026-12-01', arrears: 0, overpayment: 10 }, '2026-12-03').kind).toBe('overpayment')
    expect(balanceSummary({ as_of: '2026-10-01', arrears: 0, overpayment: 0 }, '2026-12-03')).toEqual({
      kind: 'clear',
      amount: 0,
      stale: true,
    })
  })
  it('kwoty w polskim zapisie', () => {
    expect(parseAmount('1 234,56 zł')).toBe(1234.56)
    expect(parseAmount(-12.345)).toBe(12.35)
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('abc')).toBeNull()
  })
  it('odczyt AI: stan rozliczeń, zaświadczenie, nie-ZUS', () => {
    expect(
      toBalanceRead({
        is_zus: true,
        as_of: '2026-11-30',
        nip: '123-456-78-90',
        arrears: '1 020,00',
        overpayment: 0,
        note: 'FUS',
      }),
    ).toMatchObject({
      ok: true,
      as_of: '2026-11-30',
      nip: '1234567890',
      arrears: 1020,
      overpayment: 0,
    })
    expect(toBalanceRead({ is_zus: true, as_of: '30.11.2026', no_arrears_certificate: true })).toMatchObject({
      ok: true,
      as_of: null,
      arrears: 0,
      overpayment: 0,
    })
    expect(toBalanceRead({ is_zus: false })?.ok).toBe(false)
  })
})

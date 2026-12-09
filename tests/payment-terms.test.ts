import { describe, expect, it } from 'vitest'
import { cleanPaymentRule, contractorKey, dueDateByRule, ruleForBuyer } from '@/lib/invoicing/payment-terms'

describe('termin płatności wg umowy z kontrahentem', () => {
  const corp = cleanPaymentRule({ kind: 'cutoff', cutoff_day: 18, pay_day: 3, months_before: 2, months_after: 3 })!

  it('do 18. dnia → 3. dzień drugiego miesiąca, po 18. → 3. dzień trzeciego', () => {
    expect(dueDateByRule('2026-12-10', corp)).toBe('2027-02-03')
    expect(dueDateByRule('2026-12-18', corp)).toBe('2027-02-03')
    expect(dueDateByRule('2026-12-19', corp)).toBe('2027-03-03')
    expect(dueDateByRule('2026-01-31', corp)).toBe('2026-04-03')
  })

  it('31 = ostatni dzień miesiąca (luty)', () => {
    const r = cleanPaymentRule({ kind: 'cutoff', cutoff_day: 31, pay_day: 31, months_before: 1, months_after: 1 })!
    expect(dueDateByRule('2027-01-15', r)).toBe('2027-02-28')
    expect(dueDateByRule('2028-01-15', r)).toBe('2028-02-29')
  })

  it('zwykłe dni i przesunięcie z weekendu na poniedziałek', () => {
    expect(dueDateByRule('2026-12-09', { kind: 'days', days: 30 })).toBe('2027-01-08')
    // 2027-01-09 to sobota, 2027-01-10 niedziela
    expect(dueDateByRule('2026-12-10', { kind: 'days', days: 30, weekend_to_monday: true })).toBe('2027-01-11')
    expect(dueDateByRule('2026-12-11', { kind: 'days', days: 30, weekend_to_monday: true })).toBe('2027-01-11')
  })

  it('odrzuca niepełne reguły', () => {
    expect(cleanPaymentRule({ kind: 'cutoff', cutoff_day: 18, pay_day: 3 })).toBeNull()
    expect(cleanPaymentRule({ kind: 'days', days: -1 })).toBeNull()
    expect(cleanPaymentRule(null)).toBeNull()
  })

  it('dopasowanie nabywcy po kluczu kontrahenta (NIP, potem nazwa)', () => {
    expect(contractorKey('123-456-32-18', null, 'X')).toBe('nip:1234563218')
    expect(contractorKey(null, null, '  Duża  Korporacja ')).toBe('name:duża korporacja')
    const list = [
      { contractor_key: 'name:duża korporacja', rule: { kind: 'days', days: 60 } },
      { contractor_key: 'nip:1234563218', rule: corp },
    ]
    expect(ruleForBuyer(list, { nip: '1234563218', name: 'Duża Korporacja' })?.rule.kind).toBe('cutoff')
    expect(ruleForBuyer(list, { nip: null, name: 'duża korporacja' })?.rule.days).toBe(60)
    expect(ruleForBuyer(list, { nip: '9999999999', name: 'Inna' })).toBeNull()
  })
})

describe('gotowe warunki P15–P90', () => {
  it('średnio jak w umowach: P30 ≈ 33, P45 ≈ 48, P60 ≈ 63 dni; najdłużej P60 = 79', async () => {
    const { PAYMENT_PRESETS, maxDaysForRule } = await import('@/lib/invoicing/payment-terms')
    const by = Object.fromEntries(PAYMENT_PRESETS.map(p => [p.code, p.rule]))
    expect(dueDateByRule('2026-11-02', by.P45)).toBe('2027-01-03')
    expect(dueDateByRule('2026-11-30', by.P60)).toBe('2027-01-18')
    expect(dueDateByRule('2026-11-20', by.P30)).toBe('2026-12-18')
    expect(maxDaysForRule(by.P15)).toBe(14)
    expect(maxDaysForRule(by.P60)).toBe(79)
  })
})

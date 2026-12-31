import { describe, expect, it } from 'vitest'
import {
  activeIn,
  defaultLines,
  mediaVat,
  meterUsage,
  monthTotals,
  payState,
  rentDue,
  rentedDays,
  waitsForReading,
  type MonthLine,
} from '@/lib/premises-rental/core'
import { moduleForPath } from '@/lib/modules'

const tenancy = {
  date_from: '2026-11-16',
  date_to: null as string | null,
  rent: 3000,
  vat_rate: '23',
  fees: [{ name: 'Eksploatacja', price: 300, vat_rate: '23' }],
}
const power: MonthLine = {
  kind: 'power',
  name: 'Prąd',
  unit: 'kWh',
  qty: 120,
  price: 0.8512,
  vat_rate: '23',
  meter_from: 1000,
  meter_to: 1120,
}

describe('najem lokali', () => {
  it('dni najmu i czynsz za niepełny miesiąc', () => {
    expect(rentedDays(tenancy, '2026-11')).toBe(15)
    expect(rentedDays({ ...tenancy, date_to: '2026-12-10' }, '2026-12')).toBe(10)
    expect(activeIn(tenancy, '2026-10')).toBe(false)
    expect(defaultLines(tenancy, '2026-11').map(l => l.price)).toEqual([1500, 150])
    expect(defaultLines(tenancy, '2026-12').map(l => l.price)).toEqual([3000, 300])
  })
  it('media z zeszłego miesiąca: stan „od” = poprzedni „do”, ilość czeka na odczyt', () => {
    const lines = defaultLines(tenancy, '2026-12', [
      power,
      { ...power, kind: 'internet', qty: 1, meter_from: null, meter_to: null },
    ])
    expect(lines[2]).toMatchObject({ kind: 'power', qty: null, meter_from: 1120, meter_to: null, price: 0.8512 })
    expect(lines[3]).toMatchObject({ kind: 'internet', qty: 1 })
    expect(waitsForReading(lines)).toBe(true)
  })
  it('zużycie z licznika; cofniętego nie zgadujemy', () => {
    expect([meterUsage(10.5, 12.75), meterUsage(5, 5), meterUsage(20, 3), meterUsage(5, null)]).toEqual([
      2.25,
      0,
      null,
      null,
    ])
  })
  it('suma miesiąca: kwota mediów z ceny ułamkowej zaokrąglona do groszy', () => {
    const lines = [...defaultLines(tenancy, '2026-12'), power]
    // 3000 + 300 + 102,14
    expect(monthTotals(lines, 'net')).toMatchObject({ net: 3402.14, gross: 4184.63 })
  })
  it('termin w krótszym miesiącu i stan płatności', () => {
    expect(rentDue(31, '2027-02')).toBe('2027-02-28')
    const m = { month: '2026-12', paid_on: null }
    const state = (x: typeof m | null, inv: Parameters<typeof payState>[1], today: string) =>
      payState(x, inv, 10, '2026-12', today)
    expect(state(null, null, '2026-12-20')).toBe('none')
    expect(state(m, null, '2026-12-05')).toBe('none')
    expect(state(m, null, '2026-12-11')).toBe('overdue')
    expect(state(m, { status: 'issued', payment_status: 'unpaid', due_date: '2026-12-24' }, '2026-12-20')).toBe('due')
    expect(state(m, { status: 'issued', payment_status: 'paid', due_date: '2026-12-01' }, '2026-12-20')).toBe('paid')
    expect(payState({ ...m, paid_on: '2026-12-09' }, null, 10, '2026-12', '2026-12-20')).toBe('paid')
  })
  it('ekran należy do modułu', () => expect(moduleForPath('/najem')).toBe('rentals'))
})

describe('stawka VAT mediów', () => {
  it('śmieci mają stawkę czynszu, reszta 20%', () => {
    const rent = (vat_rate: string) => [{ kind: 'rent' as const, vat_rate }]
    expect(mediaVat('waste', rent('20'))).toBe('20')
    expect(mediaVat('waste', rent('zw'))).toBe('zw')
    expect(mediaVat('waste', [])).toBe('20')
    expect(mediaVat('water', rent('20'))).toBe('20')
    expect(mediaVat('power', rent('zw'))).toBe('20')
  })
})

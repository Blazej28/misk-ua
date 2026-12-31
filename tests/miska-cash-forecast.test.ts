import { describe, expect, it } from 'vitest'
import { addDays, forecast, forecastText, monthlyAverage, type CashInput } from '@/lib/si-msk/cash-forecast-core'

const base: CashInput = {
  today: '2026-12-11',
  start: 10000,
  startNote: 'test',
  receivables: [],
  payables: [],
  taxes: [],
  monthlyFixedOut: 0,
  monthlyOtherIn: 0,
}

describe('MiSKa – prognoza gotówki', () => {
  it('addDays', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
  })
  it('bez ruchów saldo stoi', () => {
    const [h] = forecast(base, [30])
    expect(h.endCautious).toBe(10000)
    expect(h.end).toBe('2027-01-09')
  })
  it('należność w terminie wpływa w obu wariantach, zaległa tylko w optymistycznym', () => {
    const [h] = forecast(
      {
        ...base,
        receivables: [
          { date: '2026-12-20', amount: 2000, label: 'A' },
          { date: '2026-11-01', amount: 3000, label: 'B' },
        ],
      },
      [30],
    )
    expect(h.endCautious).toBe(12000)
    expect(h.endOptimistic).toBe(15000)
  })
  it('zaległy zakup płacony od razu; najniższy punkt', () => {
    const [h] = forecast(
      {
        ...base,
        start: 1000,
        payables: [{ date: '2026-12-01', amount: 1500, label: 'X' }],
        receivables: [{ date: '2026-12-15', amount: 2000, label: 'A' }],
      },
      [30],
    )
    expect(h.low).toEqual({ date: '2026-12-11', amount: -500 })
    expect(h.endCautious).toBe(1500)
  })
  it('stałe wydatki rozłożone równo', () => {
    const [h30, h60] = forecast({ ...base, monthlyFixedOut: 3000 }, [30, 60])
    expect(h30.endCautious).toBe(7000)
    expect(h60.endCautious).toBe(4000)
  })
  it('średnia miesięczna z 90 dni', () => {
    expect(monthlyAverage([-1000, -2000, -3000])).toBe(2000)
  })
  it('tekst ostrzega przy braku gotówki', () => {
    const t = forecastText(
      { ...base, start: 0, taxes: [{ date: '2026-12-20', amount: 500, label: 'VAT' }] },
      forecast({ ...base, start: 0, taxes: [{ date: '2026-12-20', amount: 500, label: 'VAT' }] }),
      'PLN',
    )
    expect(t).toContain('BRAK GOTÓWKI')
  })
})

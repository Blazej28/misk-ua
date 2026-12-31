import { describe, expect, it } from 'vitest'
import { cashGap, cashGapItem, type GapItem } from '@/lib/client/cash-gap'
import { buildTodayItems, uncheckedSources } from '@/lib/client/today'

const T = '2026-12-23'
const bal = (amount: number | null, at: string | null = T, missing = 0) => ({ amount, at, missing })
const buy = (due: string | null, amount: number): GapItem => ({ kind: 'purchase', due, amount })
const text = (...a: Parameters<typeof cashGap>) => {
  const g = cashGapItem(cashGap(...a), T)
  return g && { ...g, text: g.text.replace(/\s/g, ' '), evidence: g.evidence.replace(/\s/g, ' ') }
}

describe('Czy starczy pieniędzy na najbliższe płatności', () => {
  it('jutro 60 000 грн, na koncie 50 000 грн → brakuje 10 000 грн, pilne', () => {
    const g = cashGap(bal(50_000), [buy('2026-12-24', 60_000)], T)
    expect(g.windows).toEqual([
      { days: 7, toPay: 60_000, missing: 10_000 },
      { days: 30, toPay: 60_000, missing: 10_000 },
    ])
    expect(text(bal(50_000), [buy('2026-12-24', 60_000)], T)).toMatchObject({
      text: 'Завтра сплатити 60 000 грн, на рахунку 50 000 грн – бракує 10 000 грн',
      urgent: true,
    })
  })

  it('faktury, podatki i wypłaty liczą się razem, zaległe na dziś; brak za ponad 7 dni nie jest pilny', () => {
    const items: GapItem[] = [
      buy('2026-12-20', 1_000),
      { kind: 'tax', due: '2027-01-20', amount: 5_000 },
      { kind: 'salary', due: '2027-01-08', amount: 4_500.5 },
    ]
    const g = cashGap(bal(10_000), items, T)
    expect(g.windows.map(w => [w.toPay, w.missing])).toEqual([
      [1_000, 0],
      [10_500.5, 500.5],
    ])
    expect(text(bal(10_000), items, T)).toMatchObject({
      text: 'До 20.01.2027 сплатити 10 500,50 грн, на рахунку 10 000 грн – бракує 500,50 грн',
      urgent: false,
    })
  })

  it('bez salda albo ze starym saldem: „nie wiadomo”, nigdy „brakuje” ani cisza', () => {
    const items = [buy('2026-12-28', 700)]
    expect(cashGap(bal(null, null, 1), items, T)).toMatchObject({ state: 'unknown', first: null })
    expect(text(bal(null, null, 1), items, T)).toMatchObject({
      text: 'За 7 днів сплатити 700 грн, невідомо, чи вистачить грошей',
      evidence: 'жоден рахунок не має залишку',
    })
    expect(text(bal(10, '2026-11-30'), items, T)?.evidence).toBe('останній залишок від 30.11.2026')
    expect(text(bal(null, null, 1), [], T)).toBeNull()
  })

  it('starcza → brak wpisu; zaległości starsze niż 30 dni i płatności bez terminu nie straszą', () => {
    expect(text(bal(60_000), [buy('2026-12-24', 60_000)], T)).toBeNull()
    const g = cashGap(bal(100), [buy('2025-05-01', 9_000), buy(null, 9_000), buy('2027-03-01', 9_000)], T)
    expect(g).toMatchObject({ state: 'ok', oldOverdue: 1 })
  })

  it('„Do zrobienia dziś”: wpis z linkiem do rachunków, awaria źródła jest nazwana', () => {
    const none = { missingDocs: 0, ksefQuestions: 0, taxDueDates: [], purchasesOverdue: 0, receivablesOverdue: 0 }
    const cash = cashGap(bal(1), [buy(T, 2)], T)
    expect(buildTodayItems({ ...none, cashGap: cash }, T)).toMatchObject([
      { key: 'cash', href: '/invoices/bank/accounts', urgent: true },
    ])
    expect(uncheckedSources({ ...none, cashGap: null })).toEqual(['чи вистачить грошей на платежі'])
    expect(uncheckedSources(none)).toEqual([])
  })
})

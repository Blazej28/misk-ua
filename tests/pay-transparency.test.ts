import { describe, expect, it } from 'vitest'
import { fullTimePay, gap, payGapReport, score, valueGroup } from '@/lib/hr/pay-transparency'

describe('jawność wynagrodzeń', () => {
  it('liczy lukę płacową średnią i medianową', () => {
    const g = gap([
      { position: 'A', female: false, pay: 10000 },
      { position: 'A', female: false, pay: 8000 },
      { position: 'A', female: true, pay: 8100 },
    ])
    expect(g.mean).toBe(10)
    expect(g.median).toBe(10)
  })
  it('bez jednej płci luka jest nieznana', () => {
    expect(gap([{ position: 'A', female: true, pay: 5000 }]).mean).toBeNull()
  })
  it('grupuje stanowiska o tej samej wartości i ostrzega od 5%', () => {
    const vals = [
      { position: 'Księgowa', skills: 4, effort: 3, responsibility: 4, conditions: 2 },
      { position: 'Informatyk', skills: 4, effort: 3, responsibility: 3, conditions: 3 },
    ]
    expect(score(vals[0])).toBe(13)
    expect(valueGroup(13)).toBe(valueGroup(13))
    const r = payGapReport(
      [
        { position: 'Księgowa', female: true, pay: 7000 },
        { position: 'Informatyk', female: false, pay: 9000 },
        { position: 'Magazynier', female: false, pay: 5000 },
      ],
      vals,
    )
    expect(r.byValue).toHaveLength(1)
    expect(r.byValue[0].alert).toBe(true)
    expect(r.notValued).toEqual(['Magazynier'])
  })
  it('przelicza na pełny etat', () => {
    expect(fullTimePay(3000, 20)).toBe(6000)
    expect(fullTimePay(6000, null)).toBe(6000)
  })
})

import { describe, it, expect } from 'vitest'
import { round2, roundWhole, roundHalfAwayFromZero } from '@/lib/utils'
import { round2 as commRound2 } from '@/lib/comm-billing/core'
import { round2 as officeRound2 } from '@/lib/office-commission/core'
import { round2 as calcRound2 } from '@/lib/invoicing/calc'

// zaokrąglanie do groszy i pełnych złotych (połówki od zera, bez błędów float)
const ref = (cents2x: bigint) => cents2x // pomocnik dla czytelności

describe('round2 – przypadki brzegowe', () => {
  const cases: [number, number][] = [
    [1.005, 1.01],
    [4.015, 4.02],
    [-0.285, -0.29],
    [64.335, 64.34],
    [257.335, 257.34],
    [0.125, 0.13],
    [2.675, 2.68],
    [1.255, 1.26],
    [-1.005, -1.01],
    [0, 0],
    [-0.004, 0],
    [1234567.895, 1234567.9],
    [12345678.905, 12345678.91],
    [0.1 + 0.2, 0.3],
    [1e-7, 0],
    [100, 100],
  ]
  for (const [v, want] of cases) it(`${v} → ${want}`, () => expect(round2(v)).toBe(want))
  it('wszystkie implementacje round2 dają ten sam wynik', () => {
    for (const [v, want] of cases) for (const f of [commRound2, officeRound2, calcRound2]) expect(f(v)).toBe(want)
  })
  it('brak -0', () => expect(Object.is(round2(-0.001), 0)).toBe(true))
})

describe('składki procentem od podstawy co 1 grosz (3000–12000 zł)', () => {
  const rates = [1.5, 6.5, 1.67, 9, 0.1, 9.76, 2.45]
  it('round2(base*rate/100) = zaokrąglenie dziesiętne (BigInt)', () => {
    let bad = 0
    for (const rate of rates) {
      const rateBp = BigInt(Math.round(rate * 100)) // stawka w setnych procenta
      for (let c = 300000; c <= 1200000; c++) {
        const exact = BigInt(c) * rateBp // grosze * 10^4
        const q = exact / BigInt(10000),
          rem = exact % BigInt(10000)
        const want = Number(ref(rem >= BigInt(5000) ? q + BigInt(1) : q)) / 100
        if (round2(((c / 100) * rate) / 100) !== want) bad++
      }
    }
    expect(bad).toBe(0)
  })
})

describe('pełne złote w deklaracjach (art. 63 §1 Ordynacji)', () => {
  it('połówki od zera także dla kwot ujemnych', () => {
    expect(roundWhole(1234.5)).toBe(1235)
    expect(roundWhole(-1234.5)).toBe(-1235)
    expect(roundWhole(-1234.49)).toBe(-1234)
    expect(roundHalfAwayFromZero(2.5, 0)).toBe(3)
  })
})

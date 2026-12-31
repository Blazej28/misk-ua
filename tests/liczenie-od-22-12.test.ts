import { describe, expect, it } from 'vitest'
import { countedPeriod, periodOf } from '@/lib/billing/usage'

// Decyzja właściciela: liczniki pakietów i raporty kosztów zaczynają od zera 22.12.2026
describe('liczenie zużycia od 22.12.2026', () => {
  it('grudzień 2026 od 22., kolejne miesiące w całości', () => {
    expect(countedPeriod(periodOf('2026-12'))).toEqual({ month: '2026-12', from: '2026-12-22', to: '2027-01-01' })
    expect(countedPeriod(periodOf('2027-01'))).toEqual(periodOf('2027-01'))
  })
  it('wcześniejszy miesiąc jest pusty (początek po końcu)', () => {
    const p = countedPeriod(periodOf('2026-11'))
    expect(p.from > p.to).toBe(true)
  })
})

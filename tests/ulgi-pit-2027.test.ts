import { describe, expect, it } from 'vitest'
import { incomeDeductions, reliefLimits } from '@/lib/pit/annual'

/** Dz.U. 2026 poz. 1541: od dochodów za 2027 r. bez ulgi internetowej i na ekspansję, krew liczona podwójnie. */
const run = (year: number) =>
  incomeDeductions({ internet: 900, bloodLiters: 2, expansion: 1000 }, 100_000, 'scale', {
    year,
    businessIncome: 50_000,
  })
const amount = (r: ReturnType<typeof run>, key: string) => r.items.find(i => i.key === key)?.amount ?? 0

describe('ulgi w rocznym PIT od 2027 r.', () => {
  it('za 2026 r. bez zmian', () => {
    const r = run(2026)
    expect(amount(r, 'internet')).toBe(760)
    expect(amount(r, 'donations')).toBe(260)
    expect(r.notes.join()).not.toMatch(/internetow|ekspansj/)
  })
  it('za 2027 r.: internet z warunkiem, krew 260 zł za litr, ekspansja tylko od starych kosztów', () => {
    const r = run(2027)
    expect(amount(r, 'internet')).toBe(760)
    expect(amount(r, 'donations')).toBe(520)
    expect(r.notes.join()).toMatch(/pierwszy raz odliczono ją w zeznaniu za 2026/)
    expect(r.notes.join()).toMatch(/koszty poniesione przed 1 stycznia 2027/)
  })
  it('za 2028 r. ulgi internetowej nie ma', () => {
    expect(reliefLimits(2028).internet).toBe(0)
    expect(amount(run(2028), 'internet')).toBe(0)
  })
})

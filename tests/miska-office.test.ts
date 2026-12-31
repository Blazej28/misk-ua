import { describe, expect, it } from 'vitest'
import { officeScore, officeText, type OfficeRow } from '@/lib/si-msk/office'

const row = (id: string, o: Partial<OfficeRow> = {}): OfficeRow => ({
  id,
  name: `Firma ${id}`,
  taxOverdue: 0,
  taxSoon: 0,
  taxUnsent: 0,
  docs: 0,
  photos: 0,
  cases: 0,
  oldestCaseHours: 0,
  ...o,
})

describe('MiSKa dla biura', () => {
  it('podatek po terminie ważniejszy niż dokumenty', () => {
    expect(officeScore(row('a', { taxOverdue: 1 }))).toBeGreaterThan(officeScore(row('b', { docs: 10 })))
  })
  it('lista od najpilniejszych, puste pominięte', () => {
    const t = officeText([row('a', { docs: 2 }), row('b', { cases: 1, oldestCaseHours: 30 }), row('c')])
    expect(t.indexOf('Firma b')).toBeLessThan(t.indexOf('Firma a'))
    expect(t).not.toContain('Firma c [')
    expect(t).toContain('Przejrzane firmy klientów: 3')
  })
  it('nic pilnego', () => {
    expect(officeText([row('a')])).toContain('Nic pilnego')
  })
})

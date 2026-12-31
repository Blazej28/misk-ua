import { describe, expect, it } from 'vitest'
import { FX_GAIN_ACCOUNT, FX_LOSS_ACCOUNT, fxValuation, fxValuationEntries } from '@/lib/gl/fx-valuation'
import { validateEntry } from '@/lib/gl/auto'

const rates = { EUR: { rate: 4.3, date: '2026-12-31', table: '252/A/NBP/2026' } }

describe('wycena bilansowa rozrachunków walutowych', () => {
  const rows = fxValuation(
    [
      {
        kind: 'receivable',
        doc: 'FV/1',
        date: '2026-11-03',
        nip: '1',
        name: 'A',
        currency: 'EUR',
        remaining: 1000,
        bookRate: 4.2,
      },
      {
        kind: 'payable',
        doc: 'Z/7',
        date: '2026-12-01',
        nip: '2',
        name: 'B',
        currency: 'EUR',
        remaining: 500,
        bookRate: 4.25,
      },
      {
        kind: 'payable',
        doc: 'Z/8',
        date: '2026-12-02',
        nip: '3',
        name: 'C',
        currency: 'USD',
        remaining: 100,
        bookRate: 4,
      },
      {
        kind: 'receivable',
        doc: 'FV/2',
        date: '2026-12-02',
        nip: '1',
        name: 'A',
        currency: 'EUR',
        remaining: 0,
        bookRate: 4,
      },
    ],
    rates,
  )
  it('różnice: należność zyskuje, zobowiązanie traci', () => {
    expect(rows).toHaveLength(3)
    expect(rows.find(r => r.doc === 'FV/1')!.diff).toBe(100)
    expect(rows.find(r => r.doc === 'Z/7')!.diff).toBe(-25)
    expect(rows.find(r => r.doc === 'Z/8')!.value).toBeNull()
  })
  it('dowód wyceny i odwrócenie się bilansują', () => {
    const [val, rev] = fxValuationEntries(rows, 2026)
    expect(validateEntry(val)).toBeNull()
    expect(validateEntry(rev)).toBeNull()
    expect(val.booking_date).toBe('2026-12-31')
    expect(rev.booking_date).toBe('2027-01-01')
    expect(val.lines).toContainEqual(
      expect.objectContaining({ account_number: FX_GAIN_ACCOUNT, side: 'Ma', amount: 100 }),
    )
    expect(val.lines).toContainEqual(
      expect.objectContaining({ account_number: FX_LOSS_ACCOUNT, side: 'Wn', amount: 25 }),
    )
    expect(val.lines).toContainEqual(
      expect.objectContaining({ account_number: '202', side: 'Ma', amount: 25, settlement_doc: 'Z/7' }),
    )
    expect(rev.lines).toContainEqual(
      expect.objectContaining({ account_number: FX_GAIN_ACCOUNT, side: 'Wn', amount: 100 }),
    )
  })
  it('bez różnic – bez dowodów', () => {
    expect(fxValuationEntries([], 2026)).toEqual([])
  })
})

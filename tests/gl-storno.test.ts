import { describe, expect, it } from 'vitest'
import { validateEntry } from '@/lib/gl/auto'
import { stornoEntry, type StornoSource } from '@/lib/gl/storno'

const src: StornoSource = {
  id: '11111111-1111-1111-1111-111111111111',
  entry_no: 42,
  journal: 'ZAK',
  doc_number: 'FV/7/2026',
  doc_date: '2026-11-05',
  description: 'Zakup paliwa',
  counterparty_nip: '5260250274',
  counterparty_name: 'Stacja',
  lines: [
    { account_number: '401', side: 'Wn', amount: 100 },
    { account_number: '221', side: 'Wn', amount: 23 },
    { account_number: '202', side: 'Ma', amount: 123, settlement_doc: 'FV/7/2026' },
  ],
}

describe('storno', () => {
  it('czerwone: te same strony, kwoty ujemne, bilansuje się', () => {
    const e = stornoEntry(src, { kind: 'red', bookingDate: '2026-12-07', reason: 'błędne konto' })
    expect(e.lines.map(l => [l.side, l.account_number, l.amount])).toEqual([
      ['Wn', '401', -100],
      ['Wn', '221', -23],
      ['Ma', '202', -123],
    ])
    expect(validateEntry(e)).toBeNull()
    expect(e.reversal_of).toBe(src.id)
    expect(e.journal).toBe('PK')
    expect(e.doc_number).toBe('ST/FV/7/2026')
    expect(e.description).toContain('poz. 42')
    expect(e.description).toContain('błędne konto')
    expect(e.lines[2].settlement_doc).toBe('FV/7/2026')
  })

  it('czarne: strony zamienione, kwoty dodatnie', () => {
    const e = stornoEntry(src, { kind: 'black', bookingDate: '2026-12-07', reason: 'błędne konto' })
    expect(e.lines.map(l => [l.side, l.account_number, l.amount])).toEqual([
      ['Ma', '401', 100],
      ['Ma', '221', 23],
      ['Wn', '202', 123],
    ])
    expect(validateEntry(e)).toBeNull()
  })

  it('storno sumuje się z oryginałem do zera na każdym koncie', () => {
    for (const kind of ['red', 'black'] as const) {
      const e = stornoEntry(src, { kind, bookingDate: '2026-12-07', reason: 'test storna' })
      const saldo = new Map<string, number>()
      for (const l of [...src.lines, ...e.lines])
        saldo.set(l.account_number, (saldo.get(l.account_number) ?? 0) + (l.side === 'Wn' ? l.amount : -l.amount))
      for (const v of saldo.values()) expect(v).toBeCloseTo(0, 2)
    }
  })
})

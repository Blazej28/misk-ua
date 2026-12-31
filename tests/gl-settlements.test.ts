import { describe, it, expect } from 'vitest'
import { aging, interestRows, partySummaries, settlementItems, type SettlementLine } from '@/lib/gl/settlements'
import { elixirLine, split35, toCp1250, validateTransfer } from '@/lib/bank/elixir'

const L = (
  acc: string,
  side: 'Wn' | 'Ma',
  amount: number,
  date: string,
  doc: string | null,
  nip = '111',
  due: string | null = null,
): SettlementLine => ({
  account_number: acc,
  side,
  amount,
  booking_date: date,
  counterparty_nip: nip,
  counterparty_name: 'Odbiorca',
  settlement_doc: doc,
  due_date: due,
})

describe('rozrachunki', () => {
  const lines = [
    L('201', 'Wn', 1000, '2026-01-10', 'FV/1', '111', '2026-01-24'),
    L('201', 'Wn', 500, '2026-02-10', 'FV/2', '111', '2026-02-24'),
    L('201', 'Ma', 1000, '2026-02-03', 'FV/1'), // 10 dni po terminie
    L('201', 'Ma', 200, '2026-03-01', null), // bez dokumentu → FIFO na FV/2
    L('202', 'Ma', 800, '2026-03-01', 'Z/9', '222', '2026-03-15'),
  ]
  it('rozlicza dokumenty i FIFO zapłat bez dokumentu', () => {
    const items = settlementItems(lines, '2026-04-14')
    expect(items).toHaveLength(2)
    const fv2 = items.find(i => i.doc === 'FV/2')!
    expect(fv2.remaining).toBe(300)
    expect(fv2.direction).toBe(1)
    expect(fv2.daysOverdue).toBe(49)
    const z9 = items.find(i => i.doc === 'Z/9')!
    expect(z9.direction).toBe(-1)
    expect(z9.daysOverdue).toBe(30)
  })
  it('wiekowanie i salda kontrahentów', () => {
    const items = settlementItems(lines, '2026-04-14')
    const a = aging(items)
    expect(a.find(b => b.key === 'd60')!.receivable).toBe(300)
    expect(a.find(b => b.key === 'd30')!.payable).toBe(800)
    const p = partySummaries(items)
    expect(p.find(x => x.nip === '111')!.overdueReceivable).toBe(300)
  })
  it('nadpłata tworzy pozycję przeciwną', () => {
    const items = settlementItems(
      [L('201', 'Wn', 100, '2026-01-01', 'A', '1'), L('201', 'Ma', 150, '2026-01-05', null, '1')],
      '2026-01-31',
    )
    expect(items).toHaveLength(1)
    expect(items[0].doc).toBe('')
    expect(items[0].direction).toBe(-1)
    expect(items[0].remaining).toBe(50)
  })
  it('odsetki od zapłaty po terminie i od kwoty niezapłaconej', () => {
    const all = settlementItems(lines, '2026-04-14', { all: true })
    const rows = interestRows(all, 15.75, '2026-04-14')
    const fv1 = rows.find(r => r.doc === 'FV/1')!
    expect(fv1.days).toBe(10)
    expect(fv1.interest).toBeCloseTo((1000 * 15.75 * 10) / 36500, 2)
    // FV/2: 200 zapłacone 2026-03-01 (5 dni) i 300 niezapłacone (49 dni)
    expect(rows.filter(r => r.doc === 'FV/2').map(r => r.days)).toEqual([5, 49])
  })
})

describe('Elixir-O', () => {
  const t = {
    date: '2026-11-24',
    amount: 1234.5,
    fromAccount: '61109010140000071219812874',
    fromName: 'Firma Sp. z o.o. ul. Długa 1 00-001 Warszawa',
    toAccount: '27114020040000300201355387',
    toName: 'Dostawca',
    title: 'FV/1/2026 NIP 111',
  }
  it('buduje wiersz 110 z kwotą w groszach i numerami rozliczeniowymi', () => {
    const line = elixirLine(t)
    expect(
      line.startsWith('110,20261124,123450,10901014,0,"61109010140000071219812874","27114020040000300201355387"'),
    ).toBe(true)
    expect(line).toContain(',0,11402004,"FV/1/2026 NIP 111","","","51"')
  })
  it('dzieli tekst na linie po 35 znaków', () => {
    expect(
      split35(t.fromName)
        .split('|')
        .every(x => x.length <= 35),
    ).toBe(true)
  })
  it('waliduje rachunki i koduje polskie znaki w CP1250', () => {
    expect(validateTransfer({ ...t, toAccount: '123' })).toMatch(/rachunku odbiorcy/)
    expect(validateTransfer(t)).toBeNull()
    expect([...toCp1250('ąŁż')]).toEqual([0xb9, 0xa3, 0xbf])
  })
})

import { describe, expect, it } from 'vitest'
import { compareKsefBooks, correctionEntry, fixedLines, type BookedEntry } from '@/lib/gl/ksef-diff'
import type { GlEntryInput } from '@/lib/gl/auto'

const sale = (key: string, gross: number, vat: number): GlEntryInput => ({
  journal: 'SPR',
  doc_number: `FV/${key}`,
  doc_date: '2026-11-10',
  booking_date: '2026-11-10',
  description: 'Sprzedaż',
  counterparty_name: 'Klient',
  source_key: key,
  lines: [
    { account_number: '201', side: 'Wn', amount: gross },
    { account_number: '700', side: 'Ma', amount: gross - vat },
    { account_number: '222', side: 'Ma', amount: vat },
  ],
})
const purchase: GlEntryInput = {
  journal: 'ZAK',
  doc_number: 'FZ/1',
  doc_date: '2026-11-05',
  booking_date: '2026-11-05',
  description: 'Zakup',
  source_key: 'ksefz:p1',
  lines: [
    { account_number: '402', side: 'Wn', amount: 100 },
    { account_number: '221', side: 'Wn', amount: 23 },
    { account_number: '202', side: 'Ma', amount: 123 },
  ],
}
const booked = (e: GlEntryInput, status: 'buffer' | 'posted', lines = e.lines): BookedEntry => ({
  id: `id-${e.source_key}`,
  status,
  source_key: e.source_key!,
  doc_number: e.doc_number,
  lines,
})

describe('różnice KSeF ↔ księgi', () => {
  it('zgodne dowody nie są różnicą, nawet na innych kontach analitycznych i kosztowych', () => {
    const b = booked(purchase, 'posted', [
      { account_number: '403-2', side: 'Wn', amount: 100 },
      { account_number: '221-1', side: 'Wn', amount: 23 },
      { account_number: '202-5', side: 'Ma', amount: 123 },
    ])
    expect(compareKsefBooks([purchase], [b])).toEqual([])
  })
  it('wykrywa brak dowodu, inną kwotę i zaokrąglenie', () => {
    const a = sale('ksefs:a', 123, 23),
      b = sale('ksefs:b', 246, 46),
      c = sale('sale:c', 100.01, 18.71)
    const rows = compareKsefBooks(
      [a, b, c],
      [booked(b, 'posted', sale('x', 200, 37.4).lines), booked(c, 'buffer', sale('x', 100, 18.7).lines)],
    )
    expect(rows.map(r => [r.source_key, r.kind])).toEqual([
      ['ksefs:a', 'missing'],
      ['ksefs:b', 'amount'],
      ['sale:c', 'rounding'],
    ])
    expect(rows[1].diff).toBe(46)
    expect(rows[2].fix).toMatch(/buforze/)
  })
  it('faktura walutowa bez kursu i zaokrąglenie w samej fakturze', () => {
    const a = sale('ksefs:a', 123, 23),
      b = sale('ksefs:b', 10, 1.87)
    const rows = compareKsefBooks(
      [a, b],
      [booked(a, 'posted'), booked(b, 'posted')],
      [
        { source_key: 'ksefs:a', currency: 'EUR', exchange_rate: null },
        { source_key: 'ksefs:b', currency: 'UAH', net: 8.13, vat: 1.87, gross: 10.01 },
      ],
    )
    expect(rows.map(r => r.kind)).toEqual(['currency', 'ksef_rounding'])
  })
  it('„Popraw” w buforze zostawia konta księgowej, a dla zaksięgowanego robi PK na różnicę', () => {
    const p = sale('ksefs:b', 246, 46)
    const entry = booked(p, 'posted', [
      { account_number: '201-7', side: 'Wn', amount: 200 },
      { account_number: '701', side: 'Ma', amount: 162.6 },
      { account_number: '222', side: 'Ma', amount: 37.4 },
    ])
    expect(fixedLines(p, entry).map(l => l.account_number)).toEqual(['201-7', '701', '222'])
    const kor = correctionEntry(p, entry, '2026-11-30')!
    expect(kor.journal).toBe('PK')
    expect(kor.lines).toEqual([
      expect.objectContaining({ account_number: '201-7', side: 'Wn', amount: 46 }),
      expect.objectContaining({ account_number: '701', side: 'Ma', amount: 37.4 }),
      expect.objectContaining({ account_number: '222', side: 'Ma', amount: 8.6 }),
    ])
    const after = compareKsefBooks([p], [{ ...entry, lines: [...entry.lines, ...kor.lines] }])
    expect(after).toEqual([])
  })
})

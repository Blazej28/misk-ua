import { describe, expect, it } from 'vitest'
import {
  contractorCode,
  contractorsCsv,
  contractorsFromEntries,
  entriesCsv,
  symfoniaAms,
  toCp1250,
} from '@/lib/gl/export-formats'
import type { JpkKrEntry } from '@/lib/gl/jpk-kr-pd'

const sale: JpkKrEntry = {
  entry_no: 1,
  journal: 'SPR',
  doc_number: 'FV 1/12/2026',
  doc_date: '2026-12-01',
  booking_date: '2026-12-02',
  description: 'Sprzedaż usług {test}',
  counterparty_nip: '527-000-00-01',
  counterparty_name: 'Klient; „Ząbek” sp. z o.o.',
  ksef_number: '5270000001-20261201-ABC',
  lines: [
    { account_number: '201-1', side: 'Wn', amount: 123 },
    { account_number: '700', side: 'Ma', amount: 100 },
    { account_number: '222', side: 'Ma', amount: 23 },
  ],
}
const bo: JpkKrEntry = {
  entry_no: 0,
  journal: 'BO',
  doc_number: 'BO',
  doc_date: '2026-01-01',
  booking_date: '2026-01-01',
  description: 'Bilans otwarcia',
  lines: [{ account_number: '130', side: 'Wn', amount: 5 }],
}

describe('eksport do Symfonii (AMS)', () => {
  const txt = symfoniaAms([bo, sale])
  it('tworzy Dokument z zapisami Wn/Ma i pomija bilans otwarcia', () => {
    expect(txt.match(/Dokument\{/g)).toHaveLength(1)
    expect(txt.match(/Zapis\{/g)).toHaveLength(3)
    expect(txt).toContain('rodzaj_dok =sprzedaży')
    expect(txt).toContain('Kwota =123.00')
    expect(txt).toContain('strona =0\r\nkwota =123.00\r\nKonto =201-1')
    expect(txt).toContain('strona =1\r\nkwota =100.00\r\nKonto =700')
    expect(txt).toContain('nip =5270000001')
  })
  it('usuwa klamry z treści, żeby nie psuć struktury', () => {
    expect(txt).toContain('tresc =Sprzedaż usług test')
    expect(txt.split('{').length).toBe(txt.split('}').length)
  })
  it('koduje polskie znaki w Windows-1250', () => {
    expect([...toCp1250('Łąka ść')]).toEqual([0xa3, 0xb9, 0x6b, 0x61, 0x20, 0x9c, 0xe6])
  })
})

describe('eksport CSV', () => {
  it('daje wiersz na każdy zapis, z przecinkiem dziesiętnym i cudzysłowem przy średniku', () => {
    const csv = entriesCsv([sale])
    const rows = csv.replace(/^﻿/, '').trim().split('\r\n')
    expect(rows).toHaveLength(4)
    expect(rows[1]).toContain(';201-1;Wn;123,00;')
    expect(rows[1]).toContain('"Klient; „Ząbek” sp. z o.o."')
    expect(rows[1].endsWith('5270000001-20261201-ABC')).toBe(true)
  })
  it('kontrahenci: kod z NIP, bez NIP z nazwy, bez powtórzeń kodu', () => {
    expect(contractorCode({ name: 'Łódzka Spółka', nip: null })).toBe('LODZKASPOLKA')
    const csv = contractorsCsv([
      { name: 'A', nip: '111' },
      { name: 'Łódzka Spółka', nip: null },
      { name: 'Łódzka  Spółka!', nip: null },
    ])
    expect(csv).toContain('\r\n111;A;111;;;')
    expect(csv).toContain('LODZKASPOLKA-2')
  })
  it('zbiera kontrahentów z dekretów', () => {
    expect(contractorsFromEntries([sale, bo])).toEqual([{ name: 'Klient; „Ząbek” sp. z o.o.', nip: '5270000001' }])
  })
})

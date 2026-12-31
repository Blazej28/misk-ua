import { describe, it, expect } from 'vitest'
import { groupTaxHistory, historyTaxType, nominalDueDate, refundOf } from '@/lib/tax/history-core'

const US = 'URZĄD SKARBOWY CENTRUM ROZLICZENIOWE'
let n = 0
const tx = (title: string, amount: number, booking_date: string, counterparty_name = US) => ({
  id: `t${++n}`,
  title,
  amount,
  booking_date,
  counterparty_name,
})

describe('historia rozliczeń z wyciągów', () => {
  it('rozpoznaje typ podatku tylko wprost z tytułu', () => {
    expect(historyTaxType(tx('N 1234563218 26M09 CIT-8 39 1010 (PRZELEW US VAT', -1, '2026-10-28'))).toBe('CIT')
    expect(historyTaxType(tx('PRZELEW US VAT N 1234563218 26M03 PIT-4R', -1, '2026-04-21'))).toBe('PIT4')
    expect(
      historyTaxType(tx('URZĄD SKARBOWYCENTRUM ROZLICZENIOWEVAT-7 US-TRANSFER', -1, '2025-11-27', 'URZĄD SKARBOWY')),
    ).toBe('VAT')
    expect(historyTaxType(tx('MARZEC', -1, '2026-04-23', 'ZUS'))).toBe('ZUS')
    // Komornik i tytuł wykonawczy: bez okresu, pomijamy
    expect(
      historyTaxType(tx('KOMORNIK,NR:Z.155887933.EW.E', -1, '2026-04-10', 'PIERWSZY URZĄD SKARBOWY W GDAŃSKU')),
    ).toBeNull()
    expect(
      historyTaxType(tx('CZĘŚC. RVAT Z.160994371.MD.E 520185528', -1, '2026-04-16', 'TRZECI URZĄD SKARBOWY W GDAŃSKU')),
    ).toBeNull()
    expect(historyTaxType(tx('Faktura 1/2026', -1, '2026-04-16', 'ABC'))).toBeNull()
  })

  it('czyta zwroty nadpłat z US', () => {
    expect(
      refundOf(
        tx(
          'nadpłata z podatku VAT 9/2025 /KL/02 Data dokumentu: 11.05.2026',
          1988.96,
          '2026-05-11',
          'TRZECI URZĄD SKARBOWY W GDAŃSKU',
        ),
      ),
    ).toEqual({ month: '2025-09', tax_type: 'VAT' })
    expect(
      refundOf(
        tx(
          'Zwrot z podatku PIT-4/2024 korekta z dn. 04,09,2026 8/2024 ? /KL/03',
          83,
          '2026-09-15',
          'TRZECI URZĄD SKARBOWY W GDAŃSKU',
        ),
      ),
    ).toEqual({ month: '2024-08', tax_type: 'PIT4' })
    expect(refundOf(tx('Zapłata za FV 12/2026', 500, '2026-09-15', 'ABC'))).toBeNull()
    expect(refundOf(tx('nadpłata z podatku VAT 9/2025', -10, '2026-05-11'))).toBeNull()
  })

  it('sumuje transze za okres z tytułu (nie z daty zapłaty) i odejmuje zwroty', () => {
    const groups = groupTaxHistory([
      tx('N 1234563218 25M12 VAT-7', -15000, '2026-01-26'),
      tx('N 1234563218 25M12 VAT-7', -13000, '2026-02-09'),
      tx('N 1234563218 25M12 VAT-7', -13000, '2026-02-09'),
      tx('N 1234563218 25M11 VAT-7', -69, '2026-01-26'),
      tx('STYCZEŃ', -5633.93, '2026-02-20', 'ZUS'),
      tx('STYCZEŃ', -15000, '2026-02-23', 'ZUS'),
      tx('N 1234563218 25M09 VAT-7', -5000, '2025-10-24'),
      tx('nadpłata z podatku VAT 9/2025', 1988.96, '2026-05-11', 'TRZECI URZĄD SKARBOWY W GDAŃSKU'),
      tx('nadpłata z podatku VAT 7/2024', 653, '2026-05-15', 'TRZECI URZĄD SKARBOWY W GDAŃSKU'),
    ])
    const get = (m: string, t: string) => groups.find(g => g.month === m && g.tax_type === t)
    expect(get('2025-12', 'VAT')?.net).toBe(41000)
    expect(get('2025-12', 'VAT')?.payments).toHaveLength(3)
    expect(get('2025-11', 'VAT')?.net).toBe(69)
    expect(get('2026-01', 'ZUS')?.net).toBe(20633.93)
    expect(get('2025-09', 'VAT')?.net).toBe(3011.04)
    // Sam zwrot bez przelewu w wyciągach nie tworzy wpisu
    expect(get('2024-07', 'VAT')).toBeUndefined()
  })

  it('pomija okresy wpisane przez księgową i spoza zakresu', () => {
    const txs = [
      tx('N 1234563218 26M10 VAT-7', -56400, '2026-11-25'),
      tx('N 1234563218 26M10 PIT-4R', -2808, '2026-11-12'),
      tx('N 1234563218 23M10 PIT-4R', -1, '2023-11-12'),
    ]
    const groups = groupTaxHistory(txs, { blocked: new Set(['2026-10|VAT']), fromMonth: '2024-12' })
    expect(groups.map(g => `${g.month}|${g.tax_type}`)).toEqual(['2026-10|PIT4'])
  })

  it('wylicza nominalny termin', () => {
    expect(nominalDueDate('2026-12', 'VAT')).toBe('2027-01-25')
    expect(nominalDueDate('2026-03', 'ZUS')).toBe('2026-04-15')
    expect(nominalDueDate('2026-03', 'PIT4')).toBe('2026-04-20')
  })
})

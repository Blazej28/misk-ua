import { describe, expect, it } from 'vitest'
import { currencyLabel, fmtInCurrency, plnNote, plnOf, toPln } from '@/lib/ksef/fx-display'

// Faktura Vercel ze zdjęcia: 63,35 USD, kurs NBP 4,1325 z 11.12.2026
const usd = {
  currency: 'USD',
  net_amount: '63.35',
  vat_amount: '0.00',
  gross_amount: '63.35',
  gross_pln: '261.79',
  exchange_rate: '4.132500',
  exchange_rate_date: '2026-12-11',
}

describe('kwoty faktur w obcej walucie', () => {
  it('nie dopisuje „zł” do kwoty w USD', () => {
    expect(currencyLabel('USD')).toBe('USD')
    expect(currencyLabel('PLN')).toBe('zł')
    expect(currencyLabel(null)).toBe('zł')
    expect(fmtInCurrency(63.35, 'USD').replace(/\s/g, ' ')).toBe('63,35 USD')
  })

  it('równowartość w złotych z kolumny bazy albo z kursu', () => {
    expect(plnOf(usd)).toBe(261.79)
    expect(plnOf({ ...usd, gross_pln: null })).toBe(261.79)
    expect(plnOf({ currency: 'PLN', gross_amount: 100 })).toBe(100)
    expect(plnOf({ currency: 'EUR', gross_amount: 100 })).toBeNull()
    expect(toPln(10, usd)).toBe(41.33)
  })

  it('opis przeliczenia z kursem i datą', () => {
    expect(plnNote(usd)?.replace(/\s/g, ' ')).toBe('= 261,79 zł (kurs NBP 4,1325 z 11.12.2026)')
    expect(plnNote({ currency: 'PLN', gross_amount: 1 })).toBeNull()
  })
})

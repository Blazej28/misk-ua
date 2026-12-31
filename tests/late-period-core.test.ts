import { describe, expect, it } from 'vitest'
import {
  deadlinePassed,
  documentMonth,
  lateDeltas,
  lateOptions,
  purchaseDoubts,
  saleDoubts,
  vatDeadline,
} from '@/lib/documents/late-period-core'

const pit = { label: 'PIT', rate: 0.19, base: 'income' as const }
describe('okres rozliczony', () => {
  it('termin deklaracji z ПДВ to 20. następnego miesiąca', () => {
    expect(vatDeadline('2026-12')).toBe('2027-01-20')
    expect(deadlinePassed('2026-10', '2026-11-20')).toBe(false)
    expect(deadlinePassed('2026-10', '2026-11-26')).toBe(true)
  })
  it('miesiąc dokumentu: sprzedaż wg daty sprzedaży, zakup wg wystawienia', () => {
    expect(documentMonth({ saleDate: '2026-06-30', issueDate: '2026-07-02' })).toBe('2026-06')
    expect(documentMonth({ saleDate: '2026-06-30', issueDate: '2026-07-02' }, 'issue')).toBe('2026-07')
    expect(documentMonth({})).toBeNull()
  })
})

describe('wyliczenie różnicy', () => {
  it('sprzedaż: VAT należny i podatek od dochodu', () => {
    expect(lateDeltas('sale', { net: 1000, vat: 230 }, pit)).toEqual({
      vat: 230,
      revenue: 1000,
      cost: 0,
      tax: 190,
      taxLabel: 'PIT',
    })
  })
  it('zakup: VAT naliczony na minusie, połowa odliczenia idzie w koszt', () => {
    const d = lateDeltas('purchase', { net: 1000, vat: 230, vatDeduction: 0.5 }, pit)
    expect(d.vat).toBe(-115)
    expect(d.cost).toBe(1115)
    expect(d.tax).toBe(-211.85)
  })
  it('ryczałt: koszt nie zmienia podatku', () => {
    expect(lateDeltas('purchase', { net: 100, vat: 23 }, { label: 'Ryczałt', rate: 0.085, base: 'revenue' }).tax).toBe(
      0,
    )
  })
})

describe('opcje', () => {
  const deltas = lateDeltas('sale', { net: 1000, vat: 230 }, pit)
  it('sprzedaż po terminie: уточнюючий розрахунок, bez przenoszenia do bieżącego okresu', () => {
    const o = lateOptions('sale', { month: '2026-08', receivedMonth: '2026-12', deltas, deadlinePassed: true })
    expect(o.map(x => x.key)).toEqual(['correction', 'declaration', 'none'])
    expect(o[0].text).toContain('уточнюючий розрахунок')
  })
  it('zakup: odliczenie w bieżącym okresie jako pierwsza opcja', () => {
    const o = lateOptions('purchase', { month: '2026-09', receivedMonth: '2026-12', deltas, deadlinePassed: true })
    expect(o[0].key).toBe('current_period')
    expect(o[0].text).toContain('198.6 ПКУ')
  })
})

describe('pewny odczyt czy szkic', () => {
  const good = {
    kind: 'invoice' as const,
    number: 'FV/1/2026',
    issueDate: '2026-11-30',
    sellerNip: '5260250271',
    sellerName: 'Sklep',
    lines: [{ gross: 123 }],
    net: 100,
    vat: 23,
    gross: 123,
    currency: 'UAH',
    confidence: 0.95,
    note: null,
  }
  it('pełna, zgodna faktura PDF: bez wątpliwości', () => {
    expect(purchaseDoubts(good, { today: '2026-12-02', isPdf: true })).toEqual([])
  })
  it('słabo czytelny paragon: szkic', () => {
    expect(purchaseDoubts({ ...good, kind: 'receipt', confidence: 0.6 }, { today: '2026-12-02' })[0]).toContain('Чек')
  })
  it('zły NIP i niezgodne kwoty: wątpliwości', () => {
    const d = purchaseDoubts({ ...good, sellerNip: '1234567890', gross: 150 }, { today: '2026-12-02', isPdf: true })
    expect(d.some(x => x.includes('коду продавця'))).toBe(true)
    expect(d.some(x => x.includes('загальною сумою'))).toBe(true)
  })
  it('sprzedaż: ostrzeżenia odczytu blokują automatyczne wystawienie', () => {
    const p = {
      number: 'R 1/06/2026',
      issueDate: '2026-06-10',
      buyerNip: '5260250271',
      buyerName: 'Firma',
      confidence: 0.95,
      note: null,
      currency: 'UAH',
    }
    expect(saleDoubts(p, [], { today: '2026-12-02', isPdf: true })).toEqual([])
    expect(saleDoubts(p, ['Brak NIP-u nabywcy'], { today: '2026-12-02' })).toHaveLength(1)
  })
})

import { describe, it, expect } from 'vitest'
import { PhotoAi, toPhotoInvoice } from '@/lib/invoicing/invoice-photo-core'
import { correctionPaymentNote, fileCorrectionMessage, sameNumber } from '@/lib/invoicing/sales-corrections-core'

const base = {
  is_invoice: true,
  number: 'KOR/3/2026',
  issue_date: '2026-03-10',
  buyer_name: 'Firma X',
  buyer_nip: '5260250274',
  prices: 'net',
  items: [{ name: 'Usługa', quantity: 1, unit_price: -100, vat_rate: 23, value: -100 }],
  gross_total: '-123,00',
  confidence: 0.9,
}

describe('korekta sprzedaży z pliku', () => {
  it('rozpoznaje korektę i numer faktury korygowanej', () => {
    const p = toPhotoInvoice(
      PhotoAi.parse({ ...base, is_correction: true, corrected_number: 'FV/1/2026', net_total: -100, vat_total: -23 }),
      '1111111111',
    )
    expect(p.isCorrection).toBe(true)
    expect(p.correctedNumber).toBe('FV/1/2026')
    expect(p.grossTotal).toBe(-123)
    expect(p.netTotal).toBe(-100)
  })
  it('numer faktury korygowanej wystarczy, żeby uznać plik za korektę', () => {
    expect(toPhotoInvoice(PhotoAi.parse({ ...base, corrected_number: 'FV/1/2026' })).isCorrection).toBe(true)
  })
  it('zwykła faktura nie jest korektą (stare odczyty bez pól)', () => {
    const p = toPhotoInvoice(PhotoAi.parse({ ...base, gross_total: 123 }))
    expect(p.isCorrection).toBe(false)
    expect(p.correctedNumber).toBeNull()
  })
  it('numer porównywany bez spacji i wielkości liter', () => {
    expect(sameNumber('fv/1/2026', 'FV / 1/2026')).toBe(true)
    expect(sameNumber('FV/1/2026', 'FV/11/2026')).toBe(false)
  })
  it('notatka wpłaty jest kluczem korekty', () => {
    expect(correctionPaymentNote(' KOR/3/2026 ')).toBe('Коригування KOR/3/2026')
  })
  it('komunikat mówi, co się stało', () => {
    expect(
      fileCorrectionMessage({ number: 'KOR/3', correctedNumber: 'FV/1', originalNumber: 'FV/1', reduced: 123 }),
    ).toContain('зменшено на 123,00 грн')
    expect(
      fileCorrectionMessage({ number: 'KOR/3', correctedNumber: 'FV/1', originalNumber: null, reduced: 0 }),
    ).toContain('з’єднається само')
  })
})

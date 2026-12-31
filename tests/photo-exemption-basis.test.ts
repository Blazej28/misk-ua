import { describe, expect, it } from 'vitest'
import {
  basisFromText,
  exemptionBasisOf,
  toPhotoInvoice,
  PhotoAi,
  photoWarnings,
} from '@/lib/invoicing/invoice-photo-core'

describe('podstawa zwolnienia z faktury ze zdjęcia', () => {
  it('wycina formułkę i dopisuje „o VAT”', () => {
    expect(exemptionBasisOf('Czynność zwolniona od podatku na podst. art. 113 ust. 1 i 9 ustawy.')).toBe(
      'art. 113 ust. 1 i 9 ustawy o VAT',
    )
    expect(exemptionBasisOf('art. 43 ust. 1 pkt 18 ustawy o VAT')).toBe('art. 43 ust. 1 pkt 18 ustawy o VAT')
    expect(exemptionBasisOf('zwolnione')).toBeNull()
    expect(exemptionBasisOf(null)).toBeNull()
  })
  it('odczyt ze stawką zw ma podstawę, bez zw – nie', () => {
    const raw = PhotoAi.parse({
      is_invoice: true,
      number: 'FV/2026/07/1',
      buyer_nip: '7951799934',
      items: [{ name: 'Sprawozdanie', quantity: 70, unit_price: 250, vat_rate: 'zw' }],
      exemption_basis: 'na podst. art. 113 ust. 1 i 9 ustawy',
      confidence: 0.9,
    })
    const p = toPhotoInvoice(raw)
    expect(p.exemptionBasis).toBe('art. 113 ust. 1 i 9 ustawy o VAT')
    expect(photoWarnings(p, 17500).some(w => w.includes('podstawy zwolnienia'))).toBe(false)
    const p23 = toPhotoInvoice(
      PhotoAi.parse({ ...raw, items: [{ name: 'x', quantity: 1, unit_price: 10, vat_rate: 23 }] }),
    )
    expect(p23.exemptionBasis).toBeNull()
    const noBasis = toPhotoInvoice(PhotoAi.parse({ ...raw, exemption_basis: null }))
    expect(photoWarnings(noBasis, 17500).some(w => w.includes('podstawy zwolnienia'))).toBe(true)
  })
})

describe('podstawa zwolnienia z uwag AI', () => {
  it('wyciąga artykuł ze zdania', () => {
    expect(
      basisFromText(
        'Dokument to rachunek (nie faktura VAT) ze zwolnieniem z VAT na podst. art. 113 ust. 1 i 9, więc ceny netto równe brutto.',
      ),
    ).toBe('art. 113 ust. 1 i 9 ustawy o VAT')
    expect(basisFromText('Dokument to rachunek (zwolniony z VAT, art. 113), a opis…')).toBe('art. 113 ustawy o VAT')
    expect(basisFromText('W opisie usługi widnieje „for August”')).toBeNull()
    expect(basisFromText(null)).toBeNull()
  })
})

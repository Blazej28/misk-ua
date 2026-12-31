import { describe, expect, it } from 'vitest'
import { invoiceFileName, safeFilePart, shortPartyName } from '@/lib/invoicing/print-name'

describe('nazwa pliku PDF faktury', () => {
  it('numer z ukośnikami i nabywca', () => {
    expect(invoiceFileName('FV/1/11/2026', 'Przykład Usługi Budowlane Jan Kowalski')).toBe(
      'FV-1-11-2026_Przykład Usługi Budowlane',
    )
  })
  it('usuwa formę prawną i cudzysłowy', () => {
    expect(shortPartyName('„CZYSTO LUX” Sp. z o.o.')).toBe('CZYSTO LUX')
    expect(shortPartyName('Navigator S.A.')).toBe('Navigator')
    expect(safeFilePart('a:b*c?"d"<e>|f')).toBe('abcdef')
  })
  it('bez nabywcy albo numeru', () => {
    expect(invoiceFileName('OBE/05/10/2026', null)).toBe('OBE-05-10-2026')
    expect(invoiceFileName(null, 'Tuplex')).toBe('Faktura_Tuplex')
  })
})

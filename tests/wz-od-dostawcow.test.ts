import { describe, expect, it } from 'vitest'
import {
  extractWzNumbers,
  matchInvoiceLines,
  monthRange,
  nameSimilarity,
  sameSupplier,
  wholeInvoiceProject,
  wzKey,
} from '@/lib/purchases/wz-core'

describe('WZ od dostawców – numery', () => {
  it('ten sam klucz dla różnych zapisów numeru WZ', () => {
    expect(wzKey('WZ 12/2026')).toBe('122026')
    expect(wzKey('WZ/12/2026')).toBe('122026')
    expect(wzKey('12/2026')).toBe('122026')
    expect(wzKey('wz-12-2026')).toBe('122026')
    expect(wzKey('123/WZ/2026')).toBe('123WZ2026')
    expect(wzKey('brak')).toBe('')
  })

  it('czyta numery z pola Fa/WZ i z uwag faktury', () => {
    expect(extractWzNumbers(['WZ 5/12/2026'], [])).toEqual(['WZ 5/12/2026'])
    const n = extractWzNumbers([], ['Faktura do WZ nr 12/2026, 13/2026 i 14/2026 z dnia 03.12.2026'])
    expect(n.map(x => wzKey(x))).toEqual(['122026', '132026', '142026'])
    expect(extractWzNumbers([], ['Dostawa wg dokumentu WZ/0045/12/26']).map(x => wzKey(x))).toEqual(['00451226'])
    // Bez powtórzeń między polem a uwagami
    expect(extractWzNumbers(['12/2026'], ['WZ 12/2026'])).toHaveLength(1)
  })

  it('nie myli słów zawierających „wz” ani tekstu bez cyfr', () => {
    expect(extractWzNumbers([], ['Wzór umowy 12/2026'])).toEqual([])
    expect(extractWzNumbers([], ['WZ do uzupełnienia'])).toEqual([])
  })
})

describe('WZ od dostawców – projekty na fakturze', () => {
  const wz = [
    { name: 'Cement CEM II 25 kg', project_id: 'A' },
    { name: 'Pręt żebrowany fi 12', project_id: 'B' },
  ]
  it('pozycja faktury dostaje projekt pozycji WZ o tej samej nazwie', () => {
    const m = matchInvoiceLines(
      [
        { line_no: 1, name: 'CEMENT CEM II 25KG' },
        { line_no: 2, name: 'Pręt żebrowany FI 12 B500' },
        { line_no: 3, name: 'Transport' },
      ],
      wz,
    )
    expect(m.map(x => x.project_id)).toEqual(['A', 'B', null])
    expect(wholeInvoiceProject(m)).toBeNull()
  })
  it('jeden projekt na wszystkich WZ → cała faktura', () => {
    const m = matchInvoiceLines(
      [
        { line_no: 1, name: 'Usługa transportowa' },
        { line_no: 2, name: 'Cement' },
      ],
      [
        { name: 'Cement', project_id: 'A' },
        { name: 'Piasek', project_id: 'A' },
      ],
    )
    expect(wholeInvoiceProject(m)).toBe('A')
  })
  it('podobieństwo nazw i dostawca', () => {
    expect(nameSimilarity('Klej do płytek 25kg', 'klej do płytek 25 kg')).toBeGreaterThan(0.6)
    expect(sameSupplier('PL 526-025-02-74', '5260250274')).toBe(true)
    expect(sameSupplier('5260250274', '1111111111')).toBe(false)
    expect(sameSupplier(null, '1111111111')).toBe(true)
  })
  it('zakres miesiąca', () => {
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2027-01-01' })
    expect(monthRange('x')).toBeNull()
  })
})

describe('UA: накладні в рахунку', () => {
  it('номери накладних з приміток', () => {
    const n = extractWzNumbers([], ['Згідно видаткової накладної № РН-0000123 від 03.12.2026 та накладної РН-0000124'])
    expect(n.map(x => wzKey(x))).toEqual([wzKey('РН-0000123'), wzKey('РН-0000124')])
    expect(wzKey('ВН-15')).toBe('15')
  })
  it('ЄДРПОУ і РНОКПП не блокують', () => {
    expect(sameSupplier('12345678', '1234567890')).toBe(true)
    expect(sameSupplier('12345678', '87654321')).toBe(false)
  })
})

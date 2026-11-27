import { describe, expect, it } from 'vitest'
import { isWarehouseLine, warehouseCategory, warehouseUnit } from '@/lib/warehouse/classify'

describe('magazyn: pozycje z faktur zakupu', () => {
  it('przyjmuje towary, pomija usługi, paliwo i media', () => {
    expect(isWarehouseLine('GKBI Płyta wodoodporna 12.5 120 x 200', 'szt')).toBe(true)
    expect(isWarehouseLine('System poziom. klin 50 szt', 'szt')).toBe(true)
    expect(isWarehouseLine('Ostrza do noża 18 mm 10 szt', 'opak')).toBe(true)
    expect(isWarehouseLine('Rękawice Rnypu Black', 'par')).toBe(true)
    expect(isWarehouseLine('Montaż płytek', 'usł.')).toBe(false)
    expect(isWarehouseLine('Shell FuelSave Diesel', 'L')).toBe(false)
    expect(isWarehouseLine('Dostarczanie mediów - um. ZL/2083', 'szt')).toBe(false)
    expect(isWarehouseLine('TRANSPORT', 'szt')).toBe(false)
    expect(isWarehouseLine('WYMIANA OPON', 'rh')).toBe(false)
    expect(isWarehouseLine('Fortune 275/45 R20 NIVALIS WINTER opona', 'szt.')).toBe(false)
  })

  it('nadaje kategorie i jednostki', () => {
    expect(warehouseCategory('Wiertło SDS+ 6 x210 Perfect')).toBe('Narzędzia i sprzęt')
    expect(warehouseCategory('Ostrza do noża 18 mm')).toBe('Narzędzia i sprzęt')
    expect(warehouseCategory('RĘKAWICE POLIURETANOWE SZARE')).toBe('BHP i odzież')
    expect(warehouseCategory('KOLANO PP PLUS SZARE 110 15')).toBe('Instalacje')
    expect(warehouseCategory('GKBI Płyta wodoodporna 12.5 120 x 200')).toBe('Ściany g-k')
    expect(warehouseUnit('Sztuki')).toBe('szt.')
    expect(warehouseUnit('opk')).toBe('opak.')
    expect(warehouseUnit('m2')).toBe('m²')
    expect(warehouseUnit('PARA')).toBe('para')
  })
})

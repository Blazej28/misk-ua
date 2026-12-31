import { describe, expect, it } from 'vitest'
import {
  isMaterialLine,
  lineUnitNet,
  linkRuleFor,
  materialCategory,
  materialName,
  parsePackage,
} from '@/lib/invoicing/purchase-materials'

describe('pozycje faktur zakupowych → materiały', () => {
  it('rozpoznaje materiały i pomija narzędzia oraz usługi', () => {
    expect(isMaterialLine('GKBI Płyta wodoodporna 12.5 120 x 200')).toBe(true)
    expect(isMaterialLine('CW 75 4 m profil GypSerra')).toBe(true)
    expect(isMaterialLine('Klej do płytek elast. Expert 3 25 kg Kreisel')).toBe(true)
    expect(isMaterialLine('Grunt Bat 20l')).toBe(true)
    expect(isMaterialLine('Rękawice robocze powlekane')).toBe(false)
    expect(isMaterialLine('Wiertło do betonu 8 mm')).toBe(false)
    expect(isMaterialLine('Transport')).toBe(false)
    expect(isMaterialLine('Klejenie płyt GK z wełną na ścianach', 'usł.')).toBe(false)
    expect(isMaterialLine('Montaż ścianek działowych GK', 'szt')).toBe(false)
    expect(isMaterialLine('Folia malarska 4x5m gruba', 'szt')).toBe(false)
  })

  it('odczytuje opakowanie z nazwy', () => {
    expect(parsePackage('GKBI Płyta wodoodporna 12.5 120 x 200', 'szt')).toEqual({ qty: 2.4, unit: 'm²' })
    expect(parsePackage('GKFI Płyta wodoognioodp. 12.5 120x 260', 'szt')).toEqual({ qty: 3.12, unit: 'm²' })
    expect(parsePackage('Klej do płytek elast. Expert 3 25 kg Kreisel', 'szt')).toEqual({ qty: 25, unit: 'kg' })
    expect(parsePackage('Grunt Bat 20l', 'szt')).toEqual({ qty: 20, unit: 'l' })
    expect(parsePackage('Mapesil AC 310ml biały', 'szt')).toEqual({ qty: 0.31, unit: 'l' })
    expect(parsePackage('Wełna Aku-płyta 7.5 cm 8.64 m2', 'opak')).toEqual({ qty: 8.64, unit: 'm²' })
    expect(parsePackage('CW 75 4 m profil GypSerra', 'szt')).toEqual({ qty: 4, unit: 'mb' })
    expect(parsePackage('Profil T24 główny', 'mb')).toEqual({ qty: 1, unit: 'mb' })
    expect(parsePackage('Sufit Medicare', 'm2')).toEqual({ qty: 1, unit: 'm²' })
    expect(parsePackage('DRUT Z OCZKIEM 0500MM PREFIX (100SZT/OPAK) SIT', 'szt')).toEqual({ qty: 1, unit: 'szt.' })
  })

  it('liczy cenę netto za jednostkę, także bez ceny jednostkowej na fakturze', () => {
    expect(lineUnitNet({ no: '1', name: 'x', qty: '10', unitNet: '31.68' })).toBe(31.68)
    expect(lineUnitNet({ no: '1', name: 'x', qty: '4', net: '100' })).toBe(25)
    expect(lineUnitNet({ no: '1', name: 'x', qty: '1', unitGross: '123', rate: '23' })).toBeCloseTo(100)
  })

  it('podpina znane odpowiedniki i porządkuje nazwy', () => {
    expect(linkRuleFor('Klej do płytek elast. Expert 3 25 kg Kreisel')?.material).toBe('Klej C2TE S1')
    expect(linkRuleFor('CW 75 4 m profil GypSerra')?.rename).toBe('Profil CW 75')
    expect(linkRuleFor('GKBI Płyta wodoodporna 12.5 120 x 200')).toBeNull()
    expect(materialName('GKBI PŁYTA WODOODPORNA 12.5 120 X 200')).toBe('Gkbi płyta wodoodporna 12.5 120 x 200')
    expect(materialCategory('GKBI Płyta wodoodporna 12.5 120 x 200')).toBe('Ściany g-k')
    expect(materialCategory('Fuga Ultracolor Plus 2 kg')).toBe('Fugi')
    expect(materialCategory('Klej do płytek ZP 412 25 kg')).toBe('Kleje')
    expect(linkRuleFor('ULTRACOLOR PLUS-fuga 170 2kg krokus')?.material).toBe('Fuga cementowa CG2WA')
    expect(linkRuleFor('Knauf Betonkontakt 5kg')?.material).toBe('Grunt kontaktowy (podłoża gładkie, stare płytki)')
    expect(parsePackage('Mapesil ac zero 113 szary', 'szt')).toEqual({ qty: 0.31, unit: 'l' })
  })
})

describe('cena materiału z faktury', () => {
  it('przelicza cenę na opakowanie materiału', async () => {
    const { priceForMaterial } = await import('@/lib/invoicing/purchase-prices-store')
    // fuga 2 kg za 20,56 zł → materiał 5 kg: 51,40 zł
    expect(
      priceForMaterial({ unit_net: 20.56, package_qty: 2, package_unit: 'kg' }, { unit: 'kg', package_qty: 5 }),
    ).toBe(51.4)
    expect(
      priceForMaterial({ unit_net: 21.6, package_qty: 4, package_unit: 'mb' }, { unit: 'mb', package_qty: 3 }),
    ).toBe(16.2)
    expect(
      priceForMaterial({ unit_net: 10, package_qty: 1, package_unit: 'szt.' }, { unit: 'kg', package_qty: 5 }),
    ).toBeNull()
  })
})

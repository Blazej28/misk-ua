import { IS_UA } from '@/lib/country'
import { describe, expect, it } from 'vitest'
import { leaseTax, type Lease } from '@/lib/leases/core'
import { splitCost, type CarPart } from '@/lib/vehicles/car-split'
import { fuelKind } from '@/lib/vehicles/fuel-kind'
import { resolveVehicleCategory, suggestVehicleBooking } from '@/lib/vehicles/vat'

const xml = (l: [string, number, string][]) =>
  `<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Fa><KodWaluty>PLN</KodWaluty><RodzajFaktury>VAT</RodzajFaktury>${l
    .map(
      ([n, x, u], i) =>
        `<FaWiersz><NrWierszaFa>${i + 1}</NrWierszaFa><P_7>${n}</P_7><P_8A>${u}</P_8A><P_8B>1</P_8B><P_11>${x}</P_11><P_12>23</P_12></FaWiersz>`,
    )
    .join('')}</Fa></Faktura>`
const book = (seller: string, l: [string, number, string][]) =>
  resolveVehicleCategory('other_expenses', suggestVehicleBooking({ seller_name: seller, xml_content: xml(l) }, []))
    .category

describe('koszty aut: runda nocna 30.12.2026', () => {
  it('mało paliwa przy dużym zakupie nie zabiera połowy VAT z całej faktury', () => {
    expect(
      book('Market Budowlany', [
        ['Agregat prądotwórczy 5 kW', 5000, 'szt'],
        ['AdBlue 10 l', 40, 'l'],
      ]),
    ).toBe('other_expenses')
    expect(
      book('Jan Nowak Sp.j.', [
        ['Olej napędowy', 400, 'l'],
        ['Kawa', 10, 'szt'],
      ]),
    ).toBe('car_mixed')
  })
  it('zwykłe towary i olej do maszyn nie są paliwem do auta', () => {
    for (const n of [
      'Kawa Premium 100 kaps.',
      'Krem Active 95',
      'Papier Active 100',
      'Benzyna ekstrakcyjna 0,5l',
      'Olej napędowy do koparki',
    ])
      expect(fuelKind(n, 'szt'), n).toBeNull()
    for (const n of ['Premium 95', 'Dynamic 95', 'Super 98', 'PB95', 'Efecta 95'])
      expect(fuelKind(n, 'l'), n).toBe('petrol')
  })
  it.skipIf(IS_UA)('limit leasingu liczony od wartości auta z nieodliczonym VAT', () => {
    const l = {
      subject_kind: 'vehicle',
      car_category: 'passenger',
      emission: 'other',
      lease_type: 'operating',
      start_date: '2026-02-01',
      subject_value_net: 150000,
    }
    expect(leaseTax({ ...l, vat_deduction: '50' } as Lease, [], '2026').ratio).toBeCloseTo(100000 / 167250, 6)
    expect(leaseTax({ ...l, vat_deduction: '100' } as Lease, [], '2026').ratio).toBeCloseTo(100000 / 150000, 6)
  })
  it('korekta zamieniająca auto (razem 0 zł) zmienia koszt', () => {
    const p = (category: CarPart['category'], net: number, vat: number): CarPart => ({
      vehicle_id: null,
      label: '',
      kind: 'use',
      category,
      net,
      vat,
      cost_share: null,
    })
    expect(splitCost([p('car_mixed', -100, -23), p('car_business', 100, 23)], 0, 0, true)).toBe(16.37)
  })
  it('„Benzyna silnikowa” to paliwo, kawa na kilogramy nie', () => {
    expect(fuelKind('Benzyna silnikowa bezołowiowa 95', 'l')).toBe('petrol')
    expect(fuelKind('Kawa Premium 100', 'kg')).toBeNull()
    expect(fuelKind('Olej silnikowy 5W30 diesel', 'l')).toBeNull()
  })
})

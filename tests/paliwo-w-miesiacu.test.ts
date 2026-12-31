import { describe, expect, it } from 'vitest'
import { fuelKind, fuelLines } from '@/lib/vehicles/fuel-kind'
import { categoryForVehicle, fuelNotes, fuelPreselected, fuelTotals, toFuelInvoice } from '@/lib/vehicles/fuel-month'
import { resolveVehicleCategory, suggestVehicleBooking } from '@/lib/vehicles/vat'

describe('rodzaj paliwa z nazwy pozycji', () => {
  it.each([
    ['Benzyna bezołowiowa 95', 'l', 'petrol'],
    ['PB95', 'l', 'petrol'],
    ['EFECTA 95', 'L', 'petrol'],
    ['VERVA 98', 'litr', 'petrol'],
    ['V-Power Racing', 'l', 'petrol'],
    ['EFECTA DIESEL', 'l', 'diesel'],
    ['Olej napędowy EKODIESEL', 'l', 'diesel'],
    ['ON', 'l', 'diesel'],
    ['VERVA ON', 'l', 'diesel'],
    ['BP Ultimate Diesel', 'l', 'diesel'],
    ['Gaz LPG', 'l', 'lpg'],
    ['AUTOGAZ', 'l', 'lpg'],
    ['Gaz płynny', 'l', 'lpg'],
    ['CNG', 'm3', 'cng'],
    ['AdBlue luz', 'l', 'adblue'],
    ['AD-BLUE 10L', 'szt', 'adblue'],
  ])('%s → %s %s', (name, unit, kind) => expect(fuelKind(name, unit)).toBe(kind))

  it.each([
    ['Filtr paliwa Diesel', 'szt'],
    ['Olej silnikowy 5W30 Diesel', 'l'],
    ['Dodatek do diesla', 'szt'],
    ['Kanister na paliwo', 'szt'],
    ['Olej opałowy', 'l'],
    ['Gaz butla 11 kg', 'szt'],
    ['Add on premium', 'szt'],
    ['Spodnie Diesel 98', 'szt'],
    ['Kawa', 'szt'],
    ['Farba biała 95', 'l'],
    ['Czujnik AdBlue', 'szt'],
  ])('%s to nie paliwo', (name, unit) => expect(fuelKind(name, unit)).toBeNull())
})

const xml = (lines: [string, string, number, number, boolean?][], extra = '') =>
  `<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Fa><KodWaluty>PLN</KodWaluty><RodzajFaktury>VAT</RodzajFaktury>${extra}${lines
    .map(
      ([n, u, q, net, before], i) =>
        `<FaWiersz><NrWierszaFa>${i + 1}</NrWierszaFa><P_7>${n}</P_7><P_8A>${u}</P_8A><P_8B>${q}</P_8B><P_11>${net}</P_11><P_12>23</P_12>${before ? '<StanPrzed>1</StanPrzed>' : ''}</FaWiersz>`,
    )
    .join('')}</Fa></Faktura>`

const cars = [
  { id: 'osob', registration: 'WX 12345', vat_class: 'passenger', vat26_date: null, trips: 0 },
  { id: 'vat26', registration: 'WE 777AA', vat_class: 'passenger', vat26_date: '2026-01-10', trips: 0 },
  { id: 'ciez', registration: 'WGR 5K21', vat_class: 'truck', vat26_date: null, trips: 0 },
]
const row = (o: object) => ({
  id: 'f',
  invoice_number: 'FV/1',
  seller_name: 'ORLEN S.A.',
  issue_date: '2026-12-05',
  net_amount: 100,
  vat_amount: 23,
  currency: 'PLN',
  vehicle_id: null,
  xml_content: null as string | null,
  booking_type: 'none',
  kpir_category: null,
  vat_deduction: null,
  ...o,
})

describe('pozycje faktury', () => {
  it('dzieli diesel, AdBlue i resztę', () => {
    const r = fuelLines(
      xml([
        ['Olej napędowy', 'l', 50, 250],
        ['AdBlue', 'l', 10, 30],
        ['Kawa', 'szt', 1, 8],
      ]),
    )
    expect(r?.parts).toEqual([
      { kind: 'diesel', liters: 50, net: 250, vat: 57.5 },
      { kind: 'adblue', liters: 10, net: 30, vat: 6.9 },
    ])
    expect(r?.other).toEqual([{ name: 'Kawa', net: 8 }])
  })
  it('korekta: zostaje różnica między stanem po i przed', () => {
    const r = fuelLines(
      xml([
        ['PB95', 'l', 50, 250, true],
        ['PB95', 'l', 40, 200],
      ]),
    )
    expect(r?.parts).toEqual([{ kind: 'petrol', liters: -10, net: -50, vat: -11.5 }])
  })
  it('bez XML albo z nieczytelnym: null', () => {
    expect(fuelLines(null)).toBeNull()
    expect(fuelLines('to nie xml')).toBeNull()
  })
})

describe('faktury za paliwo z podpowiedzią VAT', () => {
  it('auto z numeru rejestracyjnego: osobowe 50%, ciężarowe 100%', () => {
    const f = (plate: string) =>
      toFuelInvoice(row({ xml_content: xml([['Olej napędowy', 'l', 50, 100]], `<X>${plate}</X>`) }), cars)
    expect(f('WX12345')).toMatchObject({ vehicle_id: 'osob', suggested: 'car_mixed' })
    expect(f('WGR5K21')).toMatchObject({ vehicle_id: 'ciez', suggested: 'car_business' })
    expect(fuelPreselected(f('WX12345')!, cars[0])).toBe(true)
  })
  it('100% dla osobowego bez przejazdów w kilometrówce: ostrzeżenie i brak zaznaczenia', () => {
    const f = toFuelInvoice(row({ vehicle_id: 'vat26', xml_content: xml([['PB95', 'l', 50, 100]]) }), cars)!
    expect(f.suggested).toBe('car_business')
    expect(fuelNotes(f, cars[1], 'car_business')).toEqual(['no_trips'])
    expect(fuelNotes(f, { ...cars[1], trips: 3 }, 'car_business')).toEqual([])
    expect(fuelNotes(f, cars[1], 'car_mixed')).toEqual([])
    expect(fuelPreselected(f, cars[1])).toBe(false)
  })
  it('kilka aut na jednej fakturze', () => {
    const f = toFuelInvoice(row({ xml_content: xml([['ON', 'l', 50, 100]], '<X>WX12345 WGR5K21</X>') }), cars)!
    expect(f.plates).toEqual(['WX 12345', 'WGR 5K21'])
    expect(fuelNotes(f, null, 'car_mixed')).toEqual(['many_cars'])
  })
  it('zaksięgowana na 100% bez auta: do sprawdzenia', () => {
    const f = toFuelInvoice(row({ booking_type: 'cost', xml_content: xml([['LPG', 'l', 50, 100]]) }), cars)!
    expect(f.booked_share).toBe(1)
    expect(fuelNotes(f, null, f.suggested)).toEqual(['no_vehicle', 'booked_other'])
  })
  it('kawa ze stacji to nie koszt auta, a stacja kontroli pojazdów to przegląd, nie paliwo', () => {
    expect(toFuelInvoice(row({ xml_content: xml([['Kawa', 'szt', 1, 8]]) }), cars)).toBeNull()
    expect(toFuelInvoice(row({ seller_name: 'Stacja Kontroli Pojazdów Nowak' }), cars)).toMatchObject({
      cost: 'service',
      parts: [],
    })
  })
  it('stacja bez pozycji (zdjęcie): na liście, ale do sprawdzenia', () => {
    const f = toFuelInvoice(row({ vehicle_id: 'osob' }), cars)!
    expect(fuelNotes(f, cars[0], f.suggested)).toEqual(['no_lines'])
  })
  it('zmiana auta zmienia odliczenie', () => {
    expect(categoryForVehicle(cars[2], '2026-12-05')).toBe('car_business')
    expect(categoryForVehicle(null, '2026-12-05')).toBe('car_mixed')
  })
  it('sumy wg rodzaju', () => {
    const a = toFuelInvoice(row({ xml_content: xml([['ON', 'l', 50, 100]]) }), cars)!
    const b = toFuelInvoice(row({ xml_content: xml([['Diesel', 'l', 10, 20]]) }), cars)!
    expect(fuelTotals([a, b])).toEqual([{ kind: 'diesel', liters: 60, net: 120, vat: 27.6 }])
  })
})

describe('paliwo od sprzedawcy, który nie wygląda na stację', () => {
  const inv = { seller_name: 'Jan Nowak Sp.j.', xml_content: xml([['Olej napędowy', 'l', 50, 100]]) }
  it('ostrożnie 50%, ale towar handlowy zostaje', () => {
    const s = suggestVehicleBooking(inv, cars)
    expect(s).toMatchObject({ category: 'car_mixed', byLines: true })
    expect(resolveVehicleCategory('other_expenses', s).category).toBe('car_mixed')
    expect(resolveVehicleCategory('goods', s).category).toBe('goods')
  })
})

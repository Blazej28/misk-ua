import { describe, expect, it } from 'vitest'
import { taxCost } from '@/lib/closing/tax-cost'
import { costByAccount } from '@/lib/gl/auto'
import { autoCostSplit, isPit } from '@/lib/vehicles/car-context'
import { carLineKind, cardTxForInvoice, proposeCarSplit, type SplitInput } from '@/lib/vehicles/car-propose'
import {
  readCarSplit,
  scaleParts,
  splitCost,
  splitDifference,
  splitHeader,
  splitVat,
  type CarPart,
} from '@/lib/vehicles/car-split'
import { vehicleCosts } from '@/lib/vehicles/costs'
import { carSettlement, fuelNotes, fuelPreselected, toFuelInvoice } from '@/lib/vehicles/fuel-month'

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const C = '00000000-0000-4000-8000-00000000000c'
const cars = [
  { id: A, registration: 'WX 12345', vat_class: 'passenger', vat26_date: null, trips: 0 },
  { id: B, registration: 'WE 777AA', vat_class: 'passenger', vat26_date: '2026-01-10', trips: 4 },
  { id: C, registration: 'WGR 5K21', vat_class: 'truck', vat26_date: null, trips: 0 },
]
type Line = { n: string; net: number; reg?: string; note?: string; q?: number; u?: string }
const xml = (lines: Line[], extra = '') =>
  `<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Fa><KodWaluty>UAH</KodWaluty><RodzajFaktury>VAT</RodzajFaktury>${extra}${lines
    .map((l, i) =>
      l.note
        ? `<DodatkowyOpis><NrWiersza>${i + 1}</NrWiersza><Klucz>Nr rejestracyjny</Klucz><Wartosc>${l.note}</Wartosc></DodatkowyOpis>`
        : '',
    )
    .join('')}${lines
    .map(
      (l, i) =>
        `<FaWiersz><NrWierszaFa>${i + 1}</NrWierszaFa><P_7>${l.n}${l.reg ? ` ${l.reg}` : ''}</P_7><P_8A>${l.u ?? 'l'}</P_8A><P_8B>${l.q ?? 10}</P_8B><P_11>${l.net}</P_11><P_12>23</P_12></FaWiersz>`,
    )
    .join('')}</Fa></Faktura>`
const inv = (net: number, xml_content: string | null, o: Partial<SplitInput> = {}): SplitInput => ({
  net,
  vat: Math.round(net * 23) / 100,
  issue_date: '2026-10-31',
  seller_name: 'ORLEN S.A.',
  xml_content,
  vehicle_id: null,
  ...o,
})
const part = (o: Partial<CarPart>): CarPart => ({
  vehicle_id: null,
  label: '',
  kind: 'use',
  category: 'car_mixed',
  net: 0,
  vat: 0,
  cost_share: null,
  ...o,
})

describe('kwoty podzielonej faktury', () => {
  // 100% VAT auto z kilometrówką, 50% grupa, bez odliczenia
  const parts = [
    part({ vehicle_id: B, category: 'car_business', net: 400, vat: 92 }),
    part({ net: 500, vat: 115 }),
    part({ category: 'no_vat_deduction', net: 100, vat: 23 }),
  ]
  it('VAT: suma części, netto tylko z prawem do odliczenia (K_42, K_43)', () => {
    expect(splitVat(parts, 1000, 230)).toEqual({ net: 900, vat: 92 + 57.5 })
  })
  it('koszt: 100% netto, 75% z netto i nieodliczonego VAT, brutto', () => {
    // 400 + 0,75 × (500 + 57,50) + 123
    expect(splitCost(parts, 1000, 230, true)).toBe(400 + 418.13 + 123)
    expect(taxCost({ net: 1000, vat: 230, category: 'car_mixed', deduction: '50', split: parts }, true)).toBe(941.13)
  })
  it('pełna księgowość: konta kosztów i VAT odliczony razem dają brutto', () => {
    const rows = scaleParts(parts, 1000, 230)
    const cost = costByAccount(rows.map(r => [r.part.category === 'no_vat_deduction' ? '402' : '409', r]))
    expect(cost).toEqual([
      { account_number: '409', side: 'Wn', amount: 400 + 557.5 },
      { account_number: '402', side: 'Wn', amount: 123 },
    ])
    expect(cost.reduce((s, x) => s + x.amount, 0) + rows.reduce((s, r) => s + r.deducted, 0)).toBe(1230)
  })
  it('zwolniony z VAT: koszt od brutto, nic do odliczenia', () => {
    const rows = scaleParts(parts, 1000, 230, false)
    expect(rows.every(r => r.deducted === 0)).toBe(true)
    expect(splitCost(parts, 1000, 230, false)).toBe(492 + 461.25 + 123)
  })
  it('waluta: części w EUR przeliczone na sumy w UAH bez zgubionego grosza', () => {
    const rows = scaleParts(parts, 4333.33, 996.67)
    expect(Math.round(rows.reduce((s, r) => s + r.net, 0) * 100) / 100).toBe(4333.33)
    expect(Math.round(rows.reduce((s, r) => s + r.vat, 0) * 100) / 100).toBe(996.67)
  })
  it('korekta (kwoty ujemne) działa tak samo', () => {
    const minus = parts.map(p => ({ ...p, net: -p.net, vat: -p.vat }))
    expect(splitVat(minus, -1000, -230)).toEqual({ net: -900, vat: -149.5 })
  })
  it('bez podziału koszt liczy się jak dotąd', () => {
    expect(taxCost({ net: 100, vat: 23, category: 'car_mixed', deduction: '50' }, true)).toBe(83.63)
  })
  it('nagłówek faktury: „0” tylko gdy nic nie jest odliczane', () => {
    expect(splitHeader(parts)).toEqual({ kpir_category: 'car_mixed', vat_deduction: '50', vehicle_id: null })
    expect(splitHeader([parts[2]]).vat_deduction).toBe('0')
    expect(splitHeader([parts[0]])).toEqual({ kpir_category: 'car_business', vat_deduction: '100', vehicle_id: B })
  })
  it('zły podział jest odrzucany', () => {
    expect(readCarSplit([])).toBeNull()
    expect(readCarSplit('x')).toBeNull()
    expect(readCarSplit([{ ...parts[0], category: 'salaries' }])).toBeNull()
    expect(readCarSplit([{ ...parts[0], cost_share: 1.2 }])).toBeNull()
    expect(readCarSplit([{ ...parts[0], vehicle_id: 'x' }])).toBeNull()
    expect(readCarSplit([{ ...parts[0], net: null }])).toBeNull()
    expect(splitDifference(parts, 1000.01, 230)).toEqual({ net: 0.01, vat: 0 })
  })
})

describe('rodzaj kosztu auta z pozycji', () => {
  it.each([
    ['Olej napędowy', 'fuel'],
    ['Opony zimowe 205/55 R16', 'tires'],
    ['Wymiana opon', 'tires'],
    ['Parking strzeżony', 'parking'],
    ['Przejazd autostradą A2', 'parking'],
    ['Wymiana oleju silnikowego', 'service'],
    ['Klocki hamulcowe przód', 'service'],
    ['Badanie techniczne pojazdu', 'service'],
    ['Mycie samochodu', 'service'],
    ['Opłata leasingowa nr 18', 'leasing'],
    ['Najem długoterminowy samochodu', 'leasing'],
    ['Ubezpieczenie OC pojazdu', 'insurance'],
    ['Serwis strony internetowej', null],
    ['Naprawa drukarki', null],
    ['Kawa', null],
    ['Usługa księgowa', null],
    ['Najem lokalu', null],
  ])('%s → %s', (name, kind) => expect(carLineKind(name, 'szt')).toBe(kind))
})

describe('podpowiedź podziału', () => {
  it('numer rejestracyjny w pozycji: każde auto ze swoim odliczeniem, reszta w grupie 50%, kawa osobno', () => {
    const p = proposeCarSplit(
      inv(
        1000,
        xml([
          { n: 'Olej napędowy', reg: 'WE 777AA', net: 300 },
          { n: 'Olej napędowy', note: 'WGR5K21', net: 400 },
          { n: 'Benzyna 95', net: 250 },
          { n: 'Kawa', net: 50 },
        ]),
      ),
      cars,
    )!
    expect(p.by).toBe('lines')
    expect(p.parts.map(x => [x.label, x.category, x.net])).toEqual([
      ['WE 777AA', 'car_business', 300],
      ['WGR 5K21', 'car_business', 400],
      ['Pozostałe auta', 'car_mixed', 250],
      ['Inne niż auto', 'other_expenses', 50],
    ])
    expect(splitDifference(p.parts, 1000, 230)).toEqual({ net: 0, vat: 0 })
  })
  it('jedno auto i samo paliwo: podział niepotrzebny', () => {
    expect(proposeCarSplit(inv(100, xml([{ n: 'ON', reg: 'WX12345', net: 100 }])), cars)).toBeNull()
  })
  it('numer spoza kartoteki: osobna część 50% z tym numerem', () => {
    const p = proposeCarSplit(
      inv(
        200,
        xml([
          { n: 'Diesel', note: 'WX 12345', net: 100 },
          { n: 'Diesel, nr rej. KR 9AB12', net: 100 },
        ]),
      ),
      cars,
    )!
    expect(p.parts.map(x => [x.label, x.vehicle_id, x.category])).toEqual([
      ['WX 12345', A, 'car_mixed'],
      ['KR 9AB12', null, 'car_mixed'],
    ])
  })
  it('faktura zbiorcza bez numerów: podział z transakcji kart paliwowych, gdy suma się zgadza', () => {
    const f = inv(1000, xml([{ n: 'Diesel', net: 1000 }]))
    const cards = [
      { tx_date: '2026-10-05', vehicle_id: B, amount: 430.5 },
      { tx_date: '2026-10-15', vehicle_id: null, amount: 799.5 },
      { tx_date: '2026-09-15', vehicle_id: A, amount: 500 },
    ]
    const p = proposeCarSplit(f, cars, { cards })!
    expect(p.by).toBe('cards')
    expect(p.parts.map(x => [x.label, x.category, x.net, x.vat])).toEqual([
      ['WE 777AA', 'car_business', 350, 80.5],
      ['Pozostałe auta', 'car_mixed', 650, 149.5],
    ])
    expect(cardTxForInvoice({ ...f, net: 1500 }, cards)).toBeNull()
  })
  it('rata leasingu: bez 75%, limit tylko od części kapitałowej, odsetki w całości', () => {
    const f = inv(
      2000,
      xml(
        [{ n: 'Opłata leasingowa nr 5', net: 2000, u: 'szt', q: 1 }],
        '<DodatkowyOpis><Klucz>Info</Klucz><Wartosc>Kapitał 1500.00 UAH, odsetki 500.00 UAH</Wartosc></DodatkowyOpis>',
      ),
      {
        seller_name: 'XYZ Leasing',
        vehicle_id: A,
      },
    )
    const p = proposeCarSplit(f, cars, { lease: { ratio: 0.5, value: 200000 } })!
    expect(p.parts.map(x => [x.kind, x.category, x.net, x.cost_share])).toEqual([
      ['lease', 'car_mixed', 1500, 0.5],
      ['lease', 'car_mixed', 500, 1],
    ])
    // (1500 + 172,50) × 50% + (500 + 57,50)
    expect(splitCost(p.parts, 2000, 460, true)).toBe(836.25 + 557.5)
    expect(proposeCarSplit(f, cars, { lease: { ratio: 1, value: 200000, financial: true } })).toBeNull()
    expect(proposeCarSplit({ ...f, vehicle_id: C }, cars)).toBeNull()
    // Zwykłe „Zaksięguj” zapisuje taki podział samo
    expect(
      autoCostSplit({ ...f, net_amount: 2000, vat_amount: 460 }, cars, {
        leases: new Map([[A, { ratio: 0.5, value: 200000 }]]),
      }),
    ).toHaveLength(2)
  })
  it('auto prywatne przedsiębiorcy na PIT: 20% kosztu, spółka nie', () => {
    const own = [{ ...cars[0], usage_kind: 'private' }]
    const f = inv(100, xml([{ n: 'ON', reg: 'WX12345', net: 100 }]))
    expect(proposeCarSplit(f, own, { pit: true })!.parts[0].cost_share).toBe(0.2)
    expect(proposeCarSplit(f, own, { pit: false })).toBeNull()
    expect([isPit('skala'), isPit('ryczalt'), isPit('cit_9'), isPit('estonski_cit'), isPit('not_set')]).toEqual([
      true,
      true,
      false,
      false,
      false,
    ])
  })
  it('zakup bez kosztu auta nie jest dzielony', () => {
    expect(proposeCarSplit(inv(100, xml([{ n: 'Kawa', net: 100 }])), cars)).toBeNull()
  })
})

const row = (o: object) => ({
  id: 'f',
  invoice_number: 'FV/1',
  seller_name: 'ORLEN S.A.',
  issue_date: '2026-10-31',
  net_amount: 1000,
  vat_amount: 230,
  currency: 'UAH',
  vehicle_id: null,
  xml_content: null as string | null,
  booking_type: 'none',
  kpir_category: null,
  vat_deduction: null,
  ...o,
})

describe('okno miesiąca i rozliczenie aut', () => {
  it('faktura w pełni przypisana do aut z kilometrówką jest zaznaczona, z grupą czeka na sprawdzenie', () => {
    const f = (reg?: string) =>
      toFuelInvoice(
        row({
          xml_content: xml([
            { n: 'Diesel', reg: 'WE777AA', net: 500 },
            { n: 'Diesel', reg, net: 500 },
          ]),
        }),
        cars,
      )!
    expect(fuelPreselected(f('WGR5K21'), null, cars)).toBe(true)
    expect(fuelPreselected(f(), null, cars)).toBe(false)
    const noTrips = cars.map(c => ({ ...c, trips: 0 }))
    expect(fuelNotes(f('WGR5K21'), null, 'car_mixed', f('WGR5K21').proposal!.parts, noTrips)).toEqual(['no_trips'])
  })
  it('opony od hurtowni z autem w pozycji trafiają na listę, towar z numerem tylko w uwagach nie', () => {
    expect(
      toFuelInvoice(row({ seller_name: 'Hurt', xml_content: xml([{ n: 'Opony zimowe', net: 1000 }]) }), cars),
    ).toMatchObject({ cost: 'tires' })
    expect(
      toFuelInvoice(
        row({ seller_name: 'Hurt', xml_content: xml([{ n: 'Cement', net: 1000 }], '<X>WX12345</X>') }),
        cars,
      ),
    ).toBeNull()
  })
  it('rozliczenie miesiąca: auto z podziału, auto bez podziału i grupa', () => {
    const split = [
      part({ vehicle_id: B, label: 'WE 777AA', category: 'car_business', net: 400, vat: 92 }),
      part({ label: 'Pozostałe auta', net: 550, vat: 126.5 }),
      part({ kind: 'other', category: 'other_expenses', net: 50, vat: 11.5 }),
    ]
    const x = xml([{ n: 'Diesel', net: 1000 }])
    const list = [
      toFuelInvoice(
        row({
          booking_type: 'cost',
          kpir_category: 'car_mixed',
          vat_deduction: '50',
          car_split: split,
          xml_content: x,
        }),
        cars,
      )!,
      toFuelInvoice(
        row({
          id: 'g',
          vehicle_id: A,
          net_amount: 100,
          vat_amount: 23,
          booking_type: 'cost',
          kpir_category: 'car_mixed',
          vat_deduction: '50',
          xml_content: x,
        }),
        cars,
      )!,
      toFuelInvoice(row({ id: 'h', xml_content: x }), cars)!,
    ]
    const r = carSettlement(list, cars, true)
    expect(r.map(y => [y.label, y.net, y.vat, y.deducted, y.cost, y.shares])).toEqual([
      ['WE 777AA', 400, 92, 92, 400, [1]],
      ['WX 12345', 100, 23, 11.5, 83.63, [0.5]],
      ['', 550, 126.5, 63.25, 459.94, [0.5]],
    ])
  })
  it('karta auta liczy tylko część tego auta, a tankowania z kart nie liczą się drugi raz', () => {
    const k = {
      id: 'f',
      issue_date: '2026-10-31',
      seller_name: 'ORLEN S.A.',
      invoice_number: 'FV/1',
      gross_amount: 1230,
      currency: 'UAH',
      car_split: [part({ vehicle_id: B, net: 400, vat: 92 }), part({ net: 600, vat: 138 })],
    }
    const base = { events: [], ksef: [k], documents: [], policies: [] }
    expect(vehicleCosts({ ...base, vehicleId: B }).total).toBe(492)
    expect(vehicleCosts({ ...base, vehicleId: A }).total).toBe(0)
    const event = {
      id: 'e',
      kind: 'fuel' as const,
      status: 'done',
      event_date: '2026-10-10',
      amount: 492,
      currency: 'UAH',
      station: 'Orlen',
      notes: null,
      document_id: null,
      ksef_invoice_id: null,
    }
    expect(vehicleCosts({ ...base, events: [event], vehicleId: B }).total).toBe(492)
  })
})

import { describe, expect, it } from 'vitest'
import {
  addMonths,
  cleanMonthDay,
  cleanTread,
  DEFAULT_SETTINGS,
  dotAgeYears,
  expandLocations,
  freeSlots,
  localDay,
  localToUtc,
  locationCode,
  matchesQuery,
  needsReplacement,
  netFromGross,
  normPlate,
  occupancy,
  phoneDigits,
  seasonPrice,
  seasonReminderToday,
  setNumber,
  stayPeriod,
  storageEndDue,
} from '@/lib/przechowalnia/core'
import {
  cleanDot,
  cleanReading,
  cleanSize,
  describeReading,
  matchCustomer,
  mergeReadings,
  platesInText,
  readingPatch,
} from '@/lib/przechowalnia/reading'
import { COUNTRY } from '@/lib/przechowalnia/country'
import { T } from '@/lib/przechowalnia/texts'

describe('przechowalnia opon – pola', () => {
  it('numer kompletu i kod miejsca', () => {
    expect(setNumber(COUNTRY.numberPrefix, 2026, 7)).toBe(`${COUNTRY.numberPrefix}-2026-0007`)
    expect(locationCode({ sector: 'A', rack: '3', shelf: '2' })).toBe('A-3-2')
    expect(locationCode({ sector: 'B', rack: '', shelf: null })).toBe('B')
  })
  it('miejsca hurtowo', () => {
    const l = expandLocations('A', [1, 2], [1, 3])
    expect(l).toHaveLength(6)
    expect(locationCode(l[5])).toBe('A-2-3')
    expect(expandLocations('  ', [1, 2], [1, 2])).toHaveLength(0)
  })
  it('tablice, telefony, bieżnik', () => {
    expect(normPlate('wa 12-345')).toBe('WA12345')
    const local = '6'.repeat(COUNTRY.phoneLocalDigits)
    expect(phoneDigits(local)).toBe(`${COUNTRY.phoneCc}${local}`)
    expect(phoneDigits('12')).toBeNull()
    expect(cleanTread(['6,5', '7', '', 'x', '25'])).toEqual([6.5, 7])
    expect(cleanMonthDay('3.1')).toBe('03-01')
    expect(cleanMonthDay('13-01')).toBeNull()
  })
})

describe('stan opon', () => {
  it('nowe opony: bieżnik poniżej progu sezonu albo stan zużyte', () => {
    expect(needsReplacement({ season: 'summer', tread_mm: [3.5, 2.9], condition: 'good' }, DEFAULT_SETTINGS)).toBe(true)
    expect(needsReplacement({ season: 'summer', tread_mm: [3.5, 4], condition: 'good' }, DEFAULT_SETTINGS)).toBe(false)
    expect(needsReplacement({ season: 'winter', tread_mm: [3.5], condition: 'good' }, DEFAULT_SETTINGS)).toBe(true)
    expect(needsReplacement({ season: 'winter', tread_mm: [], condition: 'damaged' }, DEFAULT_SETTINGS)).toBe(true)
  })
  it('wiek z DOT', () => {
    expect(dotAgeYears('2319', new Date('2026-12-07'))).toBe(7)
    expect(dotAgeYears('brak')).toBeNull()
  })
})

describe('daty i sezony', () => {
  it('okres przechowywania', () => {
    expect(addMonths('2026-08-31', 6)).toBe('2027-02-28')
    expect(stayPeriod('2026-10-15').label).toBe('2026/27')
    expect(stayPeriod('2027-01-10').label).toBe('2026/27')
    expect(stayPeriod('2027-04-02')).toMatchObject({ kind: 'summer', label: '2027' })
  })
  it('przypomnienie sezonowe przez 30 dni od daty z ustawień', () => {
    const s = { spring_reminder: '03-01', autumn_reminder: '10-01' }
    expect(seasonReminderToday('2026-10-05', s)).toEqual({
      key: 'season:2026-autumn',
      season: 'winter',
      kind: 'autumn',
    })
    expect(seasonReminderToday('2026-03-29', s)?.season).toBe('summer')
    expect(seasonReminderToday('2026-12-01', s)).toBeNull()
  })
  it('koniec przechowywania – raz na datę', () => {
    expect(
      storageEndDue({ status: 'stored', storage_until: '2026-12-15', end_notified_for: null }, '2026-12-07', 14),
    ).toBe(true)
    expect(
      storageEndDue(
        { status: 'stored', storage_until: '2026-12-15', end_notified_for: '2026-12-15' },
        '2026-12-07',
        14,
      ),
    ).toBe(false)
    expect(
      storageEndDue({ status: 'stored', storage_until: '2027-03-15', end_notified_for: null }, '2026-12-07', 14),
    ).toBe(false)
    expect(
      storageEndDue({ status: 'released', storage_until: '2026-12-10', end_notified_for: null }, '2026-12-07', 14),
    ).toBe(false)
  })
})

describe('rezerwacje', () => {
  it('godzina lokalna ↔ UTC', () => {
    const iso = localToUtc('2026-12-08', '09:00')!
    expect(localDay(iso)).toBe('2026-12-08')
    expect(localToUtc('2026-13-08', '09:00')).toBeNull()
  })
  it('wolne godziny bez zajętych i poza dniami pracy', () => {
    const hours = { from: '08:00', to: '10:00', days: [1, 2, 3, 4, 5], slot: 30 }
    const now = new Date('2026-12-01T00:00:00Z')
    expect(freeSlots('2026-12-08', hours, [], now)).toEqual(['08:00', '08:30', '09:00', '09:30'])
    const taken = [{ starts_at: localToUtc('2026-12-08', '08:30')!, duration_min: 30, status: 'confirmed' }]
    expect(freeSlots('2026-12-08', hours, taken, now)).toEqual(['08:00', '09:00', '09:30'])
    expect(freeSlots('2026-12-06', hours, [], now)).toEqual([]) // niedziela
  })
})

describe('magazyn i rozliczenia', () => {
  it('zajętość', () => {
    const o = occupancy({
      locations: [
        { id: 'a', capacity: 1, active: true },
        { id: 'b', capacity: 2, active: true },
        { id: 'c', capacity: 1, active: false },
      ],
      sets: [
        { location_id: 'a', status: 'stored' },
        { location_id: 'b', status: 'stored' },
        { location_id: null, status: 'stored' },
        { location_id: 'b', status: 'released' },
      ],
    })
    expect(o).toMatchObject({ capacity: 3, occupied: 2, free: 1, freePlaces: 1, withoutPlace: 1 })
  })
  it('cena: komplet → klient → ustawienia; netto z brutto', () => {
    expect(seasonPrice({ price_season: null }, { price_season: 150 }, { price_season: 120 })).toBe(150)
    expect(seasonPrice({ price_season: 0 }, { price_season: 150 }, { price_season: 120 })).toBe(0)
    expect(seasonPrice({}, {}, { price_season: 120 })).toBe(120)
    expect(netFromGross(123, '23')).toBe(100)
    expect(netFromGross(100, 'zw')).toBe(100)
  })
  it('wyszukiwanie po nazwisku, telefonie i rejestracji', () => {
    expect(matchesQuery(['Jan Kowalski', '600 100 200', 'WA12345'], 'kowal')).toBe(true)
    expect(matchesQuery(['Jan Kowalski', '600 100 200', 'WA12345'], 'wa 123')).toBe(true)
    expect(matchesQuery(['Jan Kowalski', '600 100 200', 'WA12345'], '600100')).toBe(true)
    expect(matchesQuery(['Jan Kowalski'], 'nowak')).toBe(false)
  })
})

describe('treści wiadomości', () => {
  it('przypomnienie sezonowe zawiera komplet i link', () => {
    const m = T.msg.season({ company: 'Serwis', season: 'autumn', sets: 'X-1', link: 'https://x/o/abc' })
    expect(m).toContain('X-1')
    expect(m).toContain('https://x/o/abc')
  })
})

describe('opony ze zdjęcia', () => {
  it('czyści odpowiedź AI', () => {
    const r = cleanReading({
      is_tire: true,
      season: 'Winter',
      quantity: '4',
      brand: ' Michelin ',
      model: 'Alpin 6',
      size: '205/55r16 91h',
      dot: 'DOT XB 4F 2321',
      tread_mm: ['6,5', 7, 'x'],
      condition: 'worn',
      damages: 'null',
      rims: 'alloy',
      tpms: 'true',
      plate: 'wx 12345',
    })
    expect(r).toMatchObject({
      is_tire: true,
      season: 'winter',
      quantity: 4,
      brand: 'Michelin',
      size: '205/55 R16 91H',
      dot: '2321',
      tread_mm: [6.5, 7],
      condition: 'worn',
      damages: null,
      rims: 'alloy',
      tpms: true,
      plate: 'WX12345',
    })
  })
  it('nie zgaduje: zły DOT, brak opon, śmieci', () => {
    expect(cleanDot('DOT 6021')).toBeNull()
    expect(cleanReading({ is_tire: false })).toMatchObject({ is_tire: false, size: null })
    expect(cleanReading('x')).toMatchObject({ is_tire: false })
    expect(cleanReading({ size: '225/45 ZR17' }).is_tire).toBe(true)
    expect(cleanSize('225/45 ZR17')).toBe('225/45 R17')
  })
  it('łączy kilka zdjęć: pierwsze pole wygrywa, gorszy stan, bieżnik razem', () => {
    const a = cleanReading({ is_tire: true, brand: 'Continental', condition: 'good', tread_mm: [6] })
    const b = cleanReading({
      is_tire: true,
      brand: 'Inny',
      size: '195/65 R15',
      condition: 'damaged',
      tread_mm: [5.5],
      damages: 'guz na boku',
    })
    expect(mergeReadings([a, b])).toMatchObject({
      brand: 'Continental',
      size: '195/65 R15',
      condition: 'damaged',
      tread_mm: [6, 5.5],
      damages: 'guz na boku',
    })
  })
  it('pola formularza tylko z odczytanych danych', () => {
    const p = readingPatch(cleanReading({ is_tire: true, size: '205/55 R16', rims: 'steel', tread_mm: [4.5] }))
    expect(p).toEqual({ size: '205/55 R16', rims: 'steel', with_rims: true, tread_mm: ['4,5'] })
    expect(describeReading(cleanReading({ is_tire: true }))).toBe(T.photo.descUnknown)
  })
  it('podpis WhatsApp o oponach', () => {
    expect(T.photo.waHint.test('Шини Петренко AA1234BB')).toBe(true)
    expect(T.photo.waHint.test('зимова гума на зберігання')).toBe(true)
    expect(T.photo.waHint.test('рахунок за товар')).toBe(false)
    expect(T.photo.waHint.test('гумор і дискусія')).toBe(false)
  })
  it('rejestracje w podpisie (bez DOT i rozmiaru felgi)', () => {
    expect(platesInText('opony Kowalski WX 12345, DOT 2321, R16 91H')).toEqual(['WX12345'])
    expect(platesInText('zimówki ka-123ab')).toEqual(['KA123AB'])
  })
  it('dopasowuje klienta: rejestracja, telefon, nazwisko', () => {
    const customers = [
      { id: 'a', name: 'Jan Kowalski', phone: '600 100 200' },
      { id: 'b', name: 'Anna Nowak', phone: null },
      { id: 'c', name: 'Piotr Nowak', phone: null },
    ]
    const vehicles = [{ customer_id: 'b', plate: 'WX12345' }]
    expect(matchCustomer('opony', 'WX12345', customers, vehicles)).toEqual({ customerId: 'b', plate: 'WX12345' })
    expect(matchCustomer('opony 600-100-200', null, customers, vehicles).customerId).toBe('a')
    expect(matchCustomer('opony Kowalski', null, customers, vehicles).customerId).toBe('a')
    expect(matchCustomer('opony Nowak', null, customers, vehicles).customerId).toBeNull()
    expect(matchCustomer('opony Anna Nowak PO 1234A', null, customers, vehicles)).toEqual({
      customerId: 'b',
      plate: 'PO1234A',
    })
  })
})

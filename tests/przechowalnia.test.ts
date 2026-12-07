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
    expect(seasonReminderToday('2026-10-05', s)).toEqual({ key: 'season:2026-autumn', season: 'winter', kind: 'autumn' })
    expect(seasonReminderToday('2026-03-29', s)?.season).toBe('summer')
    expect(seasonReminderToday('2026-12-01', s)).toBeNull()
  })
  it('koniec przechowywania – raz na datę', () => {
    expect(storageEndDue({ status: 'stored', storage_until: '2026-12-15', end_notified_for: null }, '2026-12-07', 14)).toBe(true)
    expect(storageEndDue({ status: 'stored', storage_until: '2026-12-15', end_notified_for: '2026-12-15' }, '2026-12-07', 14)).toBe(false)
    expect(storageEndDue({ status: 'stored', storage_until: '2027-03-15', end_notified_for: null }, '2026-12-07', 14)).toBe(false)
    expect(storageEndDue({ status: 'released', storage_until: '2026-12-10', end_notified_for: null }, '2026-12-07', 14)).toBe(false)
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

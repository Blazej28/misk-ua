import { describe, expect, it } from 'vitest'
import {
  cleanTripInput,
  effectiveRate,
  monthRange,
  shiftMonth,
  suggestOdometerStart,
  summarizeMonth,
  type Trip,
} from '@/lib/vehicles/mileage'
import { cleanVehicleInput } from '@/lib/vehicles/input'

const trip = (id: string, date: string, km: number, extra: Partial<Trip> = {}): Trip => ({
  id,
  vehicle_id: 'v',
  trip_date: date,
  route_from: 'Biuro',
  route_to: 'Budowa',
  purpose: 'zakup materiałów',
  distance_km: km,
  driver_name: 'Jan',
  odometer_start: null,
  odometer_end: null,
  rate_per_km: null,
  created_at: `${date}T10:00:00Z`,
  ...extra,
})

describe('stawki za km', () => {
  it('ustawowe stawki i własna niższa', () => {
    expect(effectiveRate({ rate_class: 'car_gt900' })).toBe(1.15)
    expect(effectiveRate({ rate_class: 'car_le900' })).toBe(0.89)
    expect(effectiveRate({ rate_class: 'car_gt900', rate_per_km: '0.8' })).toBe(0.8)
    expect(effectiveRate({ rate_class: 'car_le900', rate_per_km: 2 })).toBe(0.89)
  })
})

describe('miesiące', () => {
  it('zakres i przesunięcie', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
  })
})

describe('wpis przejazdu', () => {
  it('wymaga trasy, celu i km', () => {
    expect(
      cleanTripInput({ trip_date: '2026-11-03', route_from: 'A', route_to: 'B', purpose: '', distance_km: '10' }, false)
        .error,
    ).toMatch(/cel/)
    expect(
      cleanTripInput({ trip_date: '2026-11-03', route_from: 'A', route_to: 'B', purpose: 'x', distance_km: '' }, false)
        .error,
    ).toMatch(/km/)
  })
  it('km z licznika, przecinek', () => {
    expect(
      cleanTripInput(
        {
          trip_date: '2026-11-03',
          route_from: 'A',
          route_to: 'B',
          purpose: 'x',
          distance_km: '',
          odometer_start: '1000',
          odometer_end: '1085',
        },
        false,
      ).fields.distance_km,
    ).toBe(85)
    expect(
      cleanTripInput(
        { trip_date: '2026-11-03', route_from: 'A', route_to: 'B', purpose: 'x', distance_km: '12,5' },
        false,
      ).fields.distance_km,
    ).toBe(12.5)
    expect(cleanTripInput({ odometer_start: '1100', odometer_end: '1000' }, true).error).toMatch(/mniejszy/)
  })
})

describe('podsumowanie miesiąca', () => {
  it('numer kolejny ciągły, suma i różnica z licznikiem', () => {
    const s = summarizeMonth({
      trips: [trip('b', '2026-11-05', 40), trip('a', '2026-11-02', 85.5)],
      numberOffset: 12,
      odometerStart: 10000,
      odometerEnd: 10130,
      vehicle: { usage_kind: 'company' },
    })
    expect(s.rows.map(r => [r.id, r.no])).toEqual([
      ['a', 13],
      ['b', 14],
    ])
    expect(s.totalKm).toBe(125.5)
    expect(s.odometerKm).toBe(130)
    expect(s.difference).toBe(4.5)
    expect(s.amount).toBeNull()
  })
  it('auto prywatne: kwota po stawce zapisanej przy wpisie', () => {
    const s = summarizeMonth({
      trips: [trip('a', '2026-11-02', 100, { rate_per_km: 0.89 }), trip('b', '2026-11-03', 10)],
      numberOffset: 0,
      odometerStart: null,
      odometerEnd: null,
      vehicle: { usage_kind: 'private', rate_class: 'car_gt900' },
    })
    expect(s.amount).toBe(100.5)
    expect(s.difference).toBeNull()
  })
  it('podpowiedź licznika na początek', () => {
    expect(
      suggestOdometerStart({
        previousEnd: 5000,
        tripsBefore: [],
        eventsBefore: [{ odometer: 6000 }],
        initialOdometer: 0,
      }),
    ).toBe(5000)
    expect(
      suggestOdometerStart({
        previousEnd: null,
        tripsBefore: [{ odometer_end: 6100 }],
        eventsBefore: [{ odometer: 6000 }],
        initialOdometer: 0,
      }),
    ).toBe(6100)
    expect(suggestOdometerStart({ previousEnd: null, tripsBefore: [], eventsBefore: [], initialOdometer: 1200 })).toBe(
      1200,
    )
  })
})

describe('dane auta: kilometrówka', () => {
  it('przyjmuje rodzaj, stawkę i datę VAT-26', () => {
    const r = cleanVehicleInput(
      { usage_kind: 'private', rate_class: 'car_le900', rate_per_km: '0,7', vat26_date: '2026-11-02' },
      true,
    )
    expect(r.error).toBeUndefined()
    expect(r.fields).toMatchObject({
      usage_kind: 'private',
      rate_class: 'car_le900',
      rate_per_km: 0.7,
      vat26_date: '2026-11-02',
    })
    expect(cleanVehicleInput({ usage_kind: 'x' }, true).error).toBeTruthy()
  })
  it('bez nowych pól nie zmienia ich przy tworzeniu', () => {
    const r = cleanVehicleInput({ registration: 'WX 12345' }, false)
    expect(r.fields).not.toHaveProperty('vat26_date')
    expect(r.fields).not.toHaveProperty('usage_kind')
  })
})

import { fuelFromCode, parseRegistrationReading } from '@/lib/vehicles/registration-doc'

describe('dowód rejestracyjny', () => {
  it('czyta pola i dobiera stawkę', () => {
    const r = parseRegistrationReading(
      '{"is_registration_document":true,"registration":"wx 1234a","make":"TOYOTA","model":"PROACE","vin":"vnk-kk3bb00a123456","production_year":2021,"fuel":"D","engine_cc":1997,"category":"N1","inspection_due_date":"2027-03-14","note":null}',
    )
    expect(r).toMatchObject({
      registration: 'WX 1234A',
      make: 'Toyota',
      model: 'PROACE',
      vin: 'VNKKK3BB00A123456',
      fuel_type: 'diesel',
      rate_class: 'car_gt900',
      category: 'N1',
      inspection_due_date: '2027-03-14',
    })
  })
  it('odrzuca inny dokument', () => {
    expect(parseRegistrationReading('{"is_registration_document":false}')).toBeNull()
  })
  it('kody paliwa', () => {
    expect(fuelFromCode('P')).toBe('petrol')
    expect(fuelFromCode('LPG')).toBe('lpg')
    expect(fuelFromCode('EE')).toBe('electric')
    expect(fuelFromCode('HYBR')).toBe('hybrid')
  })
})

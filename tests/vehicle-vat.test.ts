import { describe, expect, it } from 'vitest'
import { suggestVehicleBooking, vehicleCostCategory } from '@/lib/vehicles/vat'

const cars = [
  { id: 'osob', registration: 'WX 12345', vat_class: 'passenger', vat26_date: null },
  { id: 'vat26', registration: 'WE 777AA', vat_class: 'passenger', vat26_date: '2026-01-10' },
  { id: 'ciez', registration: 'WGR 5K21', vat_class: 'truck', vat26_date: null },
]

describe('VAT od paliwa wg rodzaju auta', () => {
  it('osobowy 50%, po VAT-26 i ciężarowy 100%', () => {
    expect(vehicleCostCategory(cars[0])).toBe('car_mixed')
    expect(vehicleCostCategory(cars[1])).toBe('car_business')
    expect(vehicleCostCategory(cars[2])).toBe('car_business')
  })
  it('rozpoznaje auto po numerze rejestracyjnym w fakturze', () => {
    const s = suggestVehicleBooking(
      {
        seller_name: 'ORLEN S.A.',
        xml_content: '<DodatkowyOpis>Nr rej. WGR5K21</DodatkowyOpis><P_7>Olej napędowy</P_7>',
      },
      cars,
    )
    expect(s).toMatchObject({ vehicle_id: 'ciez', registration: 'WGR 5K21', category: 'car_business', fuel: true })
  })
  it('faktura przypisana do auta ma pierwszeństwo', () => {
    expect(
      suggestVehicleBooking({ vehicle_id: 'osob', seller_name: 'Shell', xml_content: 'WGR5K21' }, cars)?.vehicle_id,
    ).toBe('osob')
  })
  it('paliwo bez auta: ostrożnie 50%', () => {
    expect(
      suggestVehicleBooking({ seller_name: 'Circle K Polska', xml_content: '<P_7>Benzyna PB95</P_7>' }, cars),
    ).toMatchObject({ vehicle_id: null, category: 'car_mixed', noVehicle: true })
  })
  it('zwykły zakup nie dotyczy auta', () => {
    expect(suggestVehicleBooking({ seller_name: 'PSB Mrówka', xml_content: '<P_7>Płyta g-k</P_7>' }, cars)).toBeNull()
  })
})

import { resolveVehicleCategory } from '@/lib/vehicles/vat'
describe('wybór kategorii przy księgowaniu', () => {
  const s = {
    vehicle_id: 'osob',
    registration: 'WX 12345',
    category: 'car_mixed' as const,
    noVehicle: false,
    fuel: true,
  }
  it('ogólna kategoria → kategoria auta', () => {
    expect(resolveVehicleCategory('other_expenses', s)).toEqual({ category: 'car_mixed', vehicle_id: 'osob' })
  })
  it('wybór wprost zostaje', () => {
    expect(resolveVehicleCategory('no_vat_deduction', s)).toEqual({ category: 'no_vat_deduction', vehicle_id: 'osob' })
    expect(resolveVehicleCategory('other_expenses', null)).toEqual({ category: 'other_expenses', vehicle_id: null })
  })
})

import { vehicleVatSummary } from '@/lib/vehicles/vat'
describe('sposób rozliczenia auta w karcie', () => {
  it('opis wg rodzaju auta', () => {
    expect(vehicleVatSummary({ vat_class: 'truck' })).toMatch(/100% VAT/)
    expect(vehicleVatSummary({ vat_class: 'passenger', vat26_date: '2026-03-01' })).toMatch(/VAT-26 \(od 01.03.2026\)/)
    expect(vehicleVatSummary({})).toMatch(/50% VAT/)
    expect(vehicleVatSummary({ usage_kind: 'private' })).toMatch(/prywatne/)
  })
})

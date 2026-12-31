import { describe, expect, it } from 'vitest'
import { suggestVehicleBooking, vehicleCostCategory } from '@/lib/vehicles/vat'

// art. 86a ust. 12 i 13 ustawy o VAT – 100% VAT od wydatków objętych VAT-26
describe('VAT-26 a data wydatku', () => {
  const car = { vat_class: 'passenger', vat26_date: '2027-01-10' }

  it('VAT-26 z 10.01.2027 nie zmienia odliczenia faktury z 5.11.2026 (spóźnione zgłoszenie → 50%)', () => {
    expect(vehicleCostCategory(car, '2026-11-05')).toBe('car_mixed')
  })

  it('wydatek z grudnia 2026, VAT-26 do 25.01.2027 → 100%', () => {
    expect(vehicleCostCategory(car, '2026-12-28')).toBe('car_business')
    expect(vehicleCostCategory({ ...car, vat26_date: '2027-01-25' }, '2026-12-28')).toBe('car_business')
    expect(vehicleCostCategory({ ...car, vat26_date: '2027-01-26' }, '2026-12-28')).toBe('car_mixed')
  })

  it('wydatek od 1. dnia miesiąca złożenia VAT-26 i później → 100%', () => {
    expect(vehicleCostCategory({ ...car, vat26_date: '2027-03-20' }, '2027-03-01')).toBe('car_business')
    expect(vehicleCostCategory(car, '2027-02-14')).toBe('car_business')
  })

  it('bez VAT-26 50%, ciężarowe 100%, bez daty wydatku jak dotąd', () => {
    expect(vehicleCostCategory({ vat_class: 'passenger', vat26_date: null }, '2027-02-01')).toBe('car_mixed')
    expect(vehicleCostCategory({ vat_class: 'truck', vat26_date: null }, '2027-02-01')).toBe('car_business')
    expect(vehicleCostCategory(car)).toBe('car_business')
  })

  it('podpowiedź przy księgowaniu bierze datę faktury', () => {
    const vehicles = [{ id: 'v1', registration: 'WA12345', ...car }]
    expect(suggestVehicleBooking({ vehicle_id: 'v1', issue_date: '2026-11-05' }, vehicles)?.category).toBe('car_mixed')
    expect(suggestVehicleBooking({ vehicle_id: 'v1', issue_date: '2027-01-12' }, vehicles)?.category).toBe(
      'car_business',
    )
  })
})

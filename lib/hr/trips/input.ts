import { type TripInput } from './core'
import { RATE_CLASSES, type RateClass } from '@/lib/vehicles/mileage'

export const DT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
const num = (v: unknown) => Math.max(0, Number(String(v ?? '').replace(/\s/g, '').replace(',', '.')) || 0)
export const str = (v: unknown, n = 300) => (typeof v === 'string' ? v.trim().slice(0, n) : '')

/** Dane z formularza delegacji → wejście do rozliczenia (także do zapisu w meals/costs). */
export function tripInput(b: Record<string, unknown>): TripInput & { costs: { description: string; amount: number }[] } {
  const meals = (b.meals ?? {}) as Record<string, unknown>
  const costs = (Array.isArray(b.costs) ? b.costs : [])
    .slice(0, 30)
    .map(c => ({ description: str((c as Record<string, unknown>).description, 200), amount: num((c as Record<string, unknown>).amount) }))
    .filter(c => c.description || c.amount)
  const mileage = (Array.isArray(b.mileage) ? b.mileage : [])
    .slice(0, 10)
    .map(m => ({
      km: num((m as Record<string, unknown>).km),
      rateClass: (RATE_CLASSES as readonly string[]).includes(String((m as Record<string, unknown>).rateClass)) ? ((m as Record<string, unknown>).rateClass as RateClass) : 'car_gt900',
    }))
    .filter(m => m.km > 0)
  return {
    start: str(b.start, 16),
    end: str(b.end, 16),
    country: str(b.country, 2).toUpperCase() || 'PL',
    meals: { breakfast: Math.floor(num(meals.breakfast)), lunch: Math.floor(num(meals.lunch)), dinner: Math.floor(num(meals.dinner)) },
    lumpNights: Math.floor(num(b.lumpNights)),
    hotelAmount: num(b.hotelAmount),
    hotelNights: Math.floor(num(b.hotelNights)),
    localTransport: !!b.localTransport,
    mileage,
    otherCostsPln: costs.reduce((s, c) => s + c.amount, 0),
    rate: num(b.rate),
    advancePln: num(b.advance),
    costs,
  }
}


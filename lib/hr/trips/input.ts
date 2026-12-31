import { type TripInput } from './core'

export const DT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
const num = (v: unknown) =>
  Math.max(
    0,
    Number(
      String(v ?? '')
        .replace(/\s/g, '')
        .replace(',', '.'),
    ) || 0,
  )
export const str = (v: unknown, n = 300) => (typeof v === 'string' ? v.trim().slice(0, n) : '')

/** Дані форми відрядження → вхід до розрахунку (зберігається також у meals/costs). */
export function tripInput(
  b: Record<string, unknown>,
): TripInput & { costs: { description: string; amount: number }[] } {
  const meals = (b.meals ?? {}) as Record<string, unknown>
  const costs = (Array.isArray(b.costs) ? b.costs : [])
    .slice(0, 30)
    .map(c => ({
      description: str((c as Record<string, unknown>).description, 200),
      amount: num((c as Record<string, unknown>).amount),
    }))
    .filter(c => c.description || c.amount)
  return {
    start: str(b.start, 16),
    end: str(b.end, 16),
    country: str(b.country, 2).toUpperCase() || 'UA',
    dailyUah: num(b.dailyUah),
    dailyEur: num(b.dailyEur),
    rate: num(b.rate),
    meals: {
      breakfast: Math.floor(num(meals.breakfast)),
      lunch: Math.floor(num(meals.lunch)),
      dinner: Math.floor(num(meals.dinner)),
    },
    hotelAmount: num(b.hotelAmount),
    hotelNights: Math.floor(num(b.hotelNights)),
    otherCostsUah: costs.reduce((s, c) => s + c.amount, 0),
    advanceUah: num(b.advance),
    costs,
  }
}

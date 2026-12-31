import { cleanSteps } from './core'

/** Pola ścieżki akceptacji z formularza (Ustawienia faktur → Akceptacja). */
export function parsePathBody(b: Record<string, unknown>) {
  const kind = b.kind === 'sale' ? 'sale' : b.kind === 'purchase' ? 'purchase' : null
  const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(String(v).replace(',', '.')))
  const min = num(b.min_amount)
  const max = num(b.max_amount)
  if ((min !== null && (Number.isNaN(min) || min < 0)) || (max !== null && (Number.isNaN(max) || max < 0)))
    return { error: 'Zła kwota' }
  if (min !== null && max !== null && max < min) return { error: 'Kwota „do” jest mniejsza niż „od”' }
  const steps = cleanSteps(b.steps)
  const name = typeof b.name === 'string' ? b.name.trim().slice(0, 120) : ''
  return {
    kind,
    name,
    min_amount: min,
    max_amount: max,
    steps,
    category_id: typeof b.category_id === 'string' && b.category_id ? b.category_id : null,
    active: b.active !== false,
  }
}

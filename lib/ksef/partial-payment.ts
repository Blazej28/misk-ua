/** Częściowa zapłata faktury: z wpisanej kwoty wyznacza status płatności i zapisywaną kwotę. */
export type PartialResult = { payment_status: 'unpaid' | 'partial' | 'paid'; paid_amount: number | null }

/** Kwota z pola formularza („1 234,50”, „1234.5”) → liczba albo null, gdy nie da się odczytać. */
export function parseAmount(text: string): number | null {
  const t = text.replace(/\s| /g, '').replace(',', '.')
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null
  return Math.round(Number(t) * 100) / 100
}

export function partialPayment(paid: number, gross: number): PartialResult {
  const p = Math.round(paid * 100) / 100
  if (p <= 0) return { payment_status: 'unpaid', paid_amount: null }
  if (p >= Math.round(gross * 100) / 100) return { payment_status: 'paid', paid_amount: gross }
  return { payment_status: 'partial', paid_amount: p }
}

/** Ile zostało do zapłaty (nie mniej niż 0). */
export function remaining(gross: number, paid: number | null | undefined): number {
  return Math.max(0, Math.round((gross - (Number(paid) || 0)) * 100) / 100)
}

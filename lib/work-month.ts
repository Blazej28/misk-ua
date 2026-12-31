'use client'

/**
 * Wspólny „miesiąc pracy” w karcie przeglądarki: miesiąc wybrany strzałkami albo z listy
 * na Panelu klienta, w Fakturach (Sprzedaż) i w Zakupach otwiera się też na pozostałych
 * z tych ekranów, zamiast za każdym razem wracać do bieżącego miesiąca.
 * Tylko wybór osoby (nie automatyczne przełączenie po wyszukiwaniu) i tylko RRRR-MM
 * („Wszystkie miesiące” się nie zapamiętuje). sessionStorage: znika po zamknięciu karty.
 */
const KEY = 'misk_work_month'
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

// Zapas, gdy przeglądarka nie pozwala zapisać (np. okno prywatne w Safari)
let memory: string | null = null

export function isWorkMonth(value: unknown): value is string {
  return typeof value === 'string' && MONTH_RE.test(value)
}

/** Zapamiętany miesiąc pracy albo null (brak, zły format, serwer). */
export function readWorkMonth(): string | null {
  if (typeof window === 'undefined') return null
  try {
    const v = window.sessionStorage.getItem(KEY)
    if (isWorkMonth(v)) return v
  } catch {
    /* brak dostępu do sessionStorage */
  }
  return isWorkMonth(memory) ? memory : null
}

/** Zapamiętuje miesiąc wybrany przez osobę; inne wartości (np. 'all') pomija. */
export function saveWorkMonth(value: string): void {
  if (!isWorkMonth(value)) return
  memory = value
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(KEY, value)
  } catch {
    /* prywatne okno: zostaje pamięć do odświeżenia strony */
  }
}

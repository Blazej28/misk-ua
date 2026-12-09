/**
 * Szablon graficzny faktury (wygląd podglądu, druku i pliku PDF).
 *
 * Przy wystawianiu zapisujemy przy fakturze klucz szablonu (sales_invoices.print_template)
 * i logo z tej chwili (print_logo_id → invoice_print_logos). Dzięki temu faktura otwarta
 * później z listy, z linku dla klienta albo pobrana jako PDF wygląda tak samo jak w dniu
 * wystawienia, nawet gdy firma zmieni logo albo domyślny szablon.
 *
 * Nowy wygląd = nowy klucz (np. 'premium-2') obok starego; starego nie zmieniamy,
 * bo rysuje faktury już wystawione.
 */
export const PRINT_TEMPLATES = {
  'premium-1': { label: 'Elegancki: granat i złote linie' },
  // 9.12.2026: to samo + wyraźniejszy na papierze: ciemniejsze opisy, mocniejsze ramki, linie kolumn i wierszy w tabelach
  // (style w app/globals.css pod [data-print-template="premium-2"])
  'premium-2': { label: 'Elegancki, wyraźny w druku: ramki i linie tabeli' },
} as const

export type PrintTemplate = keyof typeof PRINT_TEMPLATES

/** Szablon dla nowo wystawianych faktur. */
export const DEFAULT_PRINT_TEMPLATE: PrintTemplate = 'premium-2'

/**
 * Szablon faktur wystawionych, zanim szablon zapisywał się przy fakturze (przed 7.12.2026):
 * domyślny szablon z chwili wdrożenia, nie uproszczony układ.
 */
export const LEGACY_PRINT_TEMPLATE: PrintTemplate = 'premium-1'

export const isPrintTemplate = (v: unknown): v is PrintTemplate => typeof v === 'string' && Object.prototype.hasOwnProperty.call(PRINT_TEMPLATES, v)

/** Którym szablonem narysować fakturę: zapisany przy fakturze, a bez zapisu – szkic domyślnym, wystawiona szablonem z wdrożenia. */
export function invoicePrintTemplate(inv: { print_template?: string | null; status?: string | null }): PrintTemplate {
  if (isPrintTemplate(inv.print_template)) return inv.print_template
  return inv.status === 'draft' || !inv.status ? DEFAULT_PRINT_TEMPLATE : LEGACY_PRINT_TEMPLATE
}

/**
 * Logo na fakturze: gdy przy wystawieniu zapisano wygląd (print_template), to logo z tamtej chwili
 * (brak logo wtedy = brak logo teraz); inaczej (szkic, stara faktura) bieżące logo firmy.
 */
export function invoiceLogo(
  inv: { print_template?: string | null },
  snapshotLogo: string | null | undefined,
  currentLogo: string | null | undefined,
): string | null {
  if (isPrintTemplate(inv.print_template)) return snapshotLogo ?? null
  return currentLogo ?? null
}

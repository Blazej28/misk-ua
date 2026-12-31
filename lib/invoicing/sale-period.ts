/**
 * Okres sprzedaży: zestawienia sprzedaży (pulpit, wynik, raport sprzedaży) liczą miesiąc
 * wg daty sprzedaży (P_6), a gdy jej nie ma – wg daty wystawienia. Daty dla VAT i podatku dochodowego
 * (zgodne z przepisami) są w lib/closing/tax-dates.ts.
 */

type Dated = { sale_date?: string | null; issue_date?: string | null }

/** Dzień, do którego miesiąca sprzedaży należy faktura (YYYY-MM-DD). */
export function saleDay(r: Dated): string {
  return String(r.sale_date || r.issue_date || '')
}

/** Czy faktura należy do okresu sprzedaży [from, to] (daty YYYY-MM-DD włącznie). */
export function inSalePeriod(r: Dated, from: string, to: string): boolean {
  const d = saleDay(r).slice(0, 10)
  return d >= from && d <= to
}

/** Czy faktura ma datę wystawienia w okresie [from, to] (widok „Wg daty wystawienia”). */
export function inIssuePeriod(r: Dated, from: string, to: string): boolean {
  const d = String(r.issue_date ?? '').slice(0, 10)
  return d >= from && d <= to
}

/**
 * Filtr PostgREST (`.or(...)`): faktury z datą sprzedaży albo datą wystawienia w okresie.
 * Wynik trzeba jeszcze zawęzić przez `inSalePeriod` / `inIssuePeriod`.
 */
export function saleOrIssueFilter(from: string, to: string, withSaleDate = true): string {
  const issue = `and(issue_date.gte.${from},issue_date.lte.${to})`
  return withSaleDate ? `and(sale_date.gte.${from},sale_date.lte.${to}),${issue}` : issue
}

/** Którą datą liczyć miesiąc sprzedaży: data sprzedaży (domyślnie) albo data wystawienia. */
export type SaleBasis = 'sale' | 'issue'

export function parseSaleBasis(v: string | null | undefined): SaleBasis {
  return v === 'issue' ? 'issue' : 'sale'
}

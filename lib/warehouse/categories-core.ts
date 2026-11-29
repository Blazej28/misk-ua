/** Wspólne (klient + serwer) funkcje list kategorii magazynu. */

export function cleanCategoryName(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 100) : ''
}

/** Lista „base” w swojej kolejności, a po niej nazwy z „extra”, których w niej brak (alfabetycznie). */
export function mergeCategoryLists(base: readonly string[], extra: readonly string[]): string[] {
  const out = [...new Set(base)]
  const rest = [...new Set(extra)].filter(c => !out.includes(c)).sort((a, b) => a.localeCompare(b, 'pl'))
  return [...out, ...rest]
}

/** Pozycja kategorii w kolejności listy (spoza listy: na końcu, alfabetycznie). */
export function categoryOrder(list: readonly string[]): (a: string, b: string) => number {
  const idx = new Map(list.map((c, i) => [c, i]))
  return (a, b) => (idx.get(a) ?? 1e6) - (idx.get(b) ?? 1e6) || a.localeCompare(b, 'pl')
}

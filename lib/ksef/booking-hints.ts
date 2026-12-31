/** Pamięć dostawcy przy księgowaniu faktur zakupu (KPiR i ryczałt). */

/** mixed: u tego dostawcy były też inne kategorie (np. paliwo raz 50%, raz 100% do różnych aut) */
export type BookingHint = { kpir_category: string; count: number; mixed?: true }

export const normalizeNip = (nip: string | null | undefined) => String(nip ?? '').replace(/\D/g, '')

/**
 * Z zaksięgowanych zakupów (najnowsze pierwsze) wybiera dla każdego NIP-u kategorię ostatniej faktury
 * i liczy, ile razy tę kategorię wybrano u tego dostawcy.
 */
export function lastCategoryBySeller(
  rows: { seller_nip: string | null; kpir_category: string | null }[],
): Record<string, BookingHint> {
  const out: Record<string, BookingHint> = {}
  for (const r of rows) {
    const nip = normalizeNip(r.seller_nip)
    if (!nip || !r.kpir_category) continue
    const cur = out[nip]
    if (!cur) out[nip] = { kpir_category: r.kpir_category, count: 1 }
    else if (cur.kpir_category === r.kpir_category) cur.count += 1
    else cur.mixed = true
  }
  return out
}

/**
 * Jedna podpowiedź dla zaznaczonych faktur: tylko gdy każda faktura z historią u dostawcy
 * wskazuje tę samą kategorię. Różne kategorie = bez podpowiedzi (księgowa wybiera sama).
 */
export function hintForInvoices(
  sellerNips: (string | null | undefined)[],
  hints: Record<string, BookingHint>,
): { kpir_category: string; known: number; total: number; mixed?: true } | null {
  const cats = new Set<string>()
  let known = 0
  let mixed = false
  for (const n of sellerNips) {
    const h = hints[normalizeNip(n)]
    if (!h) continue
    cats.add(h.kpir_category)
    known += 1
    if (h.mixed) mixed = true
  }
  if (cats.size !== 1) return null
  return { kpir_category: [...cats][0], known, total: sellerNips.length, ...(mixed ? { mixed: true as const } : {}) }
}

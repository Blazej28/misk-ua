/**
 * Filtr wyszukiwania faktur dla Supabase `.or()` (PostgREST).
 *
 * - każde słowo musi wystąpić w którymś z pól (kolejność dowolna): „castorama polska” znajdzie
 *   „CASTORAMA POLSKA SP. Z O.O.”, a „budmat sp” – „Budmat Sp. z o.o.”,
 * - NIP można wpisać z kreskami, spacjami lub z „PL” („PL 123-456-78-90”) – w polach NIP szukamy samych cyfr,
 * - znaki, które psują składnię filtra (przecinek, nawiasy, %, *, cudzysłów, \), są pomijane.
 *
 * Zwraca null, gdy po oczyszczeniu nie ma czego szukać.
 */
export function invoiceSearchOr(text: string | null | undefined, fields: string[], nipFields: string[]): string | null {
  const raw = (text ?? '').trim()
  if (!raw) return null
  const clean = (s: string) =>
    s
      .replace(/[%,()*"\\:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  // Cały tekst wygląda jak NIP (cyfry z kreskami/spacjami, ewentualnie „PL”): jedno zapytanie po cyfrach
  const digits = raw.replace(/^PL/i, '').replace(/[\s-]/g, '')
  if (/^\d{4,}$/.test(digits) && /^(PL)?[\d\s-]+$/i.test(raw)) {
    const all = [...fields, ...nipFields].map(f => `${f}.ilike.*${digits}*`)
    return all.join(',')
  }
  const words = clean(raw).split(' ').filter(Boolean).slice(0, 6)
  if (!words.length) return null
  const group = (w: string) => {
    const conds = fields.map(f => `${f}.ilike.*${w}*`)
    const d = w.replace(/-/g, '')
    if (/^\d+$/.test(d)) conds.push(...nipFields.map(f => `${f}.ilike.*${d}*`))
    else conds.push(...nipFields.map(f => `${f}.ilike.*${w}*`))
    return conds.join(',')
  }
  if (words.length === 1) return group(words[0])
  return `and(${words.map(w => `or(${group(w)})`).join(',')})`
}

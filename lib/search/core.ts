/** Wyszukiwarka Ctrl+K: wspólne funkcje (klient i serwer). */

/** Tekst do filtra `.or()` Supabase: bez znaków, które psują składnię filtra (przecinek, nawiasy, gwiazdka, %). */
export function cleanQuery(q: string): string {
  return q
    .replace(/[,()*%\\"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
}

/** Same cyfry, gdy zapytanie wygląda jak NIP (z kreskami, spacjami albo prefiksem PL). */
export function nipQuery(q: string): string | null {
  const d = q.replace(/^PL/i, '').replace(/[\s-]/g, '')
  return /^\d{4,10}$/.test(d) ? d : null
}

/** Proste dopasowanie bez wielkości liter i polskich znaków: każde słowo zapytania musi wystąpić w tekście. */
export function fold(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')
}

export function matchesAll(text: string, q: string): boolean {
  const t = fold(text)
  return fold(q)
    .split(/\s+/)
    .filter(Boolean)
    .every(w => t.includes(w))
}

export interface ScreenEntry {
  title: string
  href: string
  section?: string
}

/** Ekrany z menu bez powtórzeń adresu (pierwszy tytuł wygrywa). */
export function uniqueScreens(list: ScreenEntry[]): ScreenEntry[] {
  const seen = new Set<string>()
  return list.filter(s => {
    if (!s.href || seen.has(s.href)) return false
    seen.add(s.href)
    return true
  })
}

export interface InvoiceHit {
  id: string
  source: 'ksef' | 'sales'
  company_id: string
  number: string | null
  counterparty: string | null
  nip: string | null
  issue_date: string | null
  gross: number | null
  currency: string | null
  direction: 'sale' | 'purchase'
}

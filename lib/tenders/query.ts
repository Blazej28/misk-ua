/** Przetargi: parametry listy (filtry i sortowanie) – wspólne dla ekranu i API. */
export type TenderTab = 'active' | 'watch' | 'results' | 'archive' | 'hidden'
export type TenderSort = 'deadline' | 'published' | 'value' | 'result'

export interface TenderListRow {
  id: string
  source: 'bzp' | 'ted'
  source_id: string
  kind: 'notice' | 'result'
  title: string
  description: string | null
  buyer_name: string | null
  buyer_city: string | null
  buyer_province: string | null
  order_type: string | null
  cpv_main: string | null
  category: string | null
  published_at: string
  deadline_at: string | null
  value_amount: number | null
  value_currency: string | null
  wadium_amount: number | null
  notice_url: string | null
  notice_pdf_url: string | null
  procedure_url: string | null
  submission_url: string | null
  documents: { name: string; url: string }[]
  result_status: string | null
  result_winner: string | null
  result_price: number | null
  result_offers: number | null
  result_min_price: number | null
  result_max_price: number | null
  result_published_at: string | null
  result_notice_url: string | null
  mark?: 'watch' | 'bid' | 'hidden' | null
  /** Szkic oferty firmy przygotowany z tego przetargu. */
  offer?: { id: string; number: string; status: string } | null
  /** Pliki firmy dodane do przetargu. */
  files?: { path: string; name: string; mime: string | null; size: number; added_at: string }[]
  /** Archiwum: wynik dla firmy (zapisany ręcznie albo odczytany z ogłoszenia o wyniku). */
  outcome?: 'won' | 'lost' | 'cancelled' | 'pending'
  outcome_auto?: boolean
  /** Archiwum: nasza cena brutto (wpisana ręcznie albo z oferty przypiętej do przetargu). */
  our_price?: number | null
  our_price_saved?: boolean
}

export const TENDER_LIST_COLUMNS =
  'id, source, source_id, kind, title, description, buyer_name, buyer_city, buyer_province, order_type, cpv_main, category, published_at, deadline_at, value_amount, value_currency, wadium_amount, notice_url, notice_pdf_url, procedure_url, submission_url, documents, result_status, result_winner, result_price, result_offers, result_min_price, result_max_price, result_published_at, result_notice_url'

/** Fraza wyszukiwania bezpieczna dla filtra .or() PostgREST (bez przecinków, nawiasów i gwiazdek). */
export function safeSearch(q: string | null | undefined): string {
  return (q ?? '').replace(/[,()*%\\:"']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
}

/** Termin składania: „do N dni” (0–7, 7–14…) → zakres dat od teraz. */
export function deadlineRange(range: string | null | undefined, now = Date.now()): { from: string; to: string | null } {
  const day = 86_400_000
  const iso = (ms: number) => new Date(ms).toISOString()
  switch (range) {
    case '7':
      return { from: iso(now), to: iso(now + 7 * day) }
    case '14':
      return { from: iso(now + 7 * day), to: iso(now + 14 * day) }
    case '30':
      return { from: iso(now + 14 * day), to: iso(now + 30 * day) }
    case 'later':
      return { from: iso(now + 30 * day), to: null }
    default:
      return { from: iso(now), to: null }
  }
}

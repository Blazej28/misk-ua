/**
 * Panel biura → „KSeF klientów” → „Do zaksięgowania”: niezaksięgowane faktury zakupowe z KSeF wszystkich klientów.
 * „Zaksięguj zaznaczone wg podpowiedzi” dzieli zaznaczone faktury na paczki (firma + kategoria KPiR z pamięci dostawcy)
 * i każdą paczkę księguje istniejącym /api/ksef/inbox/book-bulk. Faktury bez podpowiedzi albo firm z pełną
 * księgowością (konto z planu kont) są pomijane – księgowa otwiera je pojedynczo.
 */
export interface UnbookedInvoice {
  id: string
  company_id: string
  company_name: string
  pelna: boolean
  ksef_number: string | null
  invoice_number: string | null
  issue_date: string | null
  seller_nip: string | null
  seller_name: string | null
  gross_amount: number
  currency: string | null
  review_status: string
  hint: string | null
  hint_count: number
  /** 'ask' = czeka na odpowiedź „Czy to zakup firmy?” – nie księgujemy masowo */
  own_check?: string | null
}

export interface BulkGroup {
  company_id: string
  company_name: string
  kpir_category: string
  ids: string[]
}

export function groupForBulkBooking(selected: UnbookedInvoice[]): {
  groups: BulkGroup[]
  bookable: number
  skipped: number
} {
  const map = new Map<string, BulkGroup>()
  let skipped = 0
  for (const i of selected) {
    if (i.pelna || !i.hint || i.own_check === 'ask') {
      skipped++
      continue
    }
    const key = `${i.company_id}|${i.hint}`
    const g = map.get(key) ?? { company_id: i.company_id, company_name: i.company_name, kpir_category: i.hint, ids: [] }
    g.ids.push(i.id)
    map.set(key, g)
  }
  const groups = [...map.values()]
  return { groups, bookable: groups.reduce((s, g) => s + g.ids.length, 0), skipped }
}

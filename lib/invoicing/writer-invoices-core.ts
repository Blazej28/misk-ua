/** Faktury zleceniodawcy w panelu protokolanta – część bez zależności serwerowych (API, UI i testy). */
import { round2 } from '@/lib/utils'

export interface ClientInvoice {
  id: string
  number: string | null
  issue_date: string | null
  net_total: number
  currency: string
  correction: boolean
  title: string | null
  project_id: string | null
  project_name: string | null
  /** Id tej faktury w MiSK i w KSeF (ta sama faktura może być w obu) */
  source_ids: string[]
}

interface SourceRow {
  id: string
  number: string | null
  ksef_number: string | null
  issue_date: string | null
  net_total: number
  currency: string
  correction: boolean
  title: string | null
  project_id: string | null
  /** Faktura z KSeF, która jest kopią faktury z MiSK */
  misk_id?: string | null
}

/**
 * „Wystawione faktury” przy protokolancie:
 * null – nie widzi (domyślnie), 'projects' – tylko z projektów, które firma mu przypisała, i z jego protokołów,
 * 'all' – wszystkie faktury jego zleceniodawcy. Zawsze tylko faktury z NIP-em jego zleceniodawcy.
 */
export function invoiceScope(defaults: unknown): 'projects' | 'all' | null {
  const v = ((defaults ?? {}) as Record<string, unknown>).show_invoices
  return v === 'projects' || v === 'all' ? v : null
}

/** Ograniczenie listy do przypisanych projektów i faktur podpiętych do własnych protokołów. */
export function limitToAssigned(rows: ClientInvoice[], projectIds: Set<string>, invoiceIds: Set<string>) {
  return rows.filter(
    r => (!!r.project_id && projectIds.has(r.project_id)) || r.source_ids.some(id => invoiceIds.has(id)),
  )
}

/**
 * Łączy faktury z MiSK i z KSeF w jedną listę: ta sama faktura (numer KSeF, powiązanie albo numer faktury) jest raz,
 * w wersji z MiSK. Projekt spoza listy protokolanta traktujemy jak brak projektu.
 */
export function mergeClientInvoices(
  sales: SourceRow[],
  ksef: SourceRow[],
  projects: Map<string, string>,
): ClientInvoice[] {
  const key = (n: string | null) => (n ?? '').replace(/\s+/g, '').toLowerCase()
  const out = sales.map(s => ({ ...s, source_ids: [s.id] }))
  for (const k of ksef) {
    const same = out.find(
      s =>
        s.id === k.misk_id ||
        (!!k.ksef_number && s.ksef_number === k.ksef_number) ||
        (!!key(k.number) && key(s.number) === key(k.number)),
    )
    if (same) {
      same.source_ids.push(k.id)
      same.project_id ??= k.project_id
      same.title ??= k.title
    } else out.push({ ...k, source_ids: [k.id] })
  }
  return out
    .map(r => {
      const name = r.project_id ? (projects.get(r.project_id) ?? null) : null
      return {
        id: r.id,
        number: r.number,
        issue_date: r.issue_date,
        net_total: r.net_total,
        currency: r.currency,
        correction: r.correction,
        title: r.title,
        project_id: name ? r.project_id : null,
        project_name: name,
        source_ids: r.source_ids,
      }
    })
    .sort(
      (a, b) =>
        String(b.issue_date ?? '').localeCompare(String(a.issue_date ?? '')) ||
        String(b.number ?? '').localeCompare(String(a.number ?? ''), 'pl', { numeric: true }),
    )
}

/**
 * Pozycje faktury jako prace do nowego protokołu: nazwa, jednostka i stawka netto; ilość protokolant wpisuje sam.
 * Ryczałt (ilość 1, np. „1 kpl” za cały miesiąc) idzie bez stawki, żeby kwota starej faktury nie przeszła do nowego protokołu.
 */
export function invoiceItemsForProtocol(
  items: {
    name: string
    unit: string
    quantity: number | string
    unit_price: number | string
    net?: number
    is_before?: boolean
  }[],
): { name: string; unit: string; quantity: string; unit_price: number | string }[] {
  return items
    .filter(i => !i.is_before && i.name?.trim())
    .map(i => {
      const q = Number(i.quantity)
      const net = Number(i.net)
      const price = q > 0 && net > 0 ? net / q : Number(i.unit_price) || 0
      return {
        name: i.name.trim(),
        unit: i.unit?.replace(/\.$/, '') || 'kpl',
        quantity: '',
        unit_price: q === 1 ? '' : round2(price),
      }
    })
}

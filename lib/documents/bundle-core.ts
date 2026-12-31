/**
 * Plik zbiorczy faktur: jeden PDF z wieloma fakturami (np. eksport z Fakturowo.pl, Fakturowni, wfirma,
 * skan kilku faktur naraz). Tu, bez zależności serwerowych: podział stron na faktury po warstwie tekstowej.
 *
 * Strona zaczyna nową fakturę, gdy ma nagłówek faktury (np. „Faktura VAT 12/2026”, „Faktura MPP FMPP/57/04/2025”)
 * z innym numerem niż poprzednia albo inny numer KSeF. Strona bez numeru (druga strona tabeli pozycji, podpisy)
 * jest dalszym ciągiem poprzedniej faktury.
 */

export interface BundlePart {
  /** Pierwsza i ostatnia strona (od 1) */
  from: number
  to: number
  number: string | null
  ksef: string | null
}

export const KSEF_NUMBER_RE = /\b\d{10}-\d{8}-[0-9A-F]{12}-[0-9A-F]{2}\b/

/** Najmniej faktur, żeby plik uznać za zbiorczy */
export const MIN_BUNDLE_PARTS = 2

const HEAD_RE = /^(?:faktura|rachunek|invoice|rechnung|facture|factura|nota\s+korygująca|korekta)\b/i
const HEADER_MARKERS = [
  /data\s+wystawienia/i,
  /data\s+sprzeda[żz]y/i,
  /\bsprzedawca\b/i,
  /\bnabywca\b/i,
  /\bwystawca\b/i,
  /\bseller\b/i,
  /\bbuyer\b/i,
  /issue\s+date|date\s+of\s+issue/i,
  /miejsce\s+wystawienia/i,
]
const DATE_RE = /^(?:\d{1,2}[.\-]\d{1,2}[.\-]\d{4}|\d{4}-\d{2}-\d{2})$/

/** Numer KSeF ze strony (pierwszy) */
export function ksefNumberIn(text: string): string | null {
  return text.match(KSEF_NUMBER_RE)?.[0] ?? null
}

/** Numer faktury z nagłówka („Faktura VAT nr FV/12/2026” → „FV/12/2026”), null gdy brak nagłówka. */
export function invoiceNumberIn(lines: string[]): string | null {
  for (const line of lines) {
    // Wiersz z kilku kolumn (pageToLines łączy je dwiema spacjami): sprawdzamy każdą komórkę
    for (const cell of line.split(/\s{2,}/)) {
      const c = cell.trim()
      if (!HEAD_RE.test(c)) continue
      const tokens = c.split(/\s+/).slice(1, 8)
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i].replace(/^(?:nr|no|numer)[.:]?/i, '').replace(/[,;:]+$/, '')
        const prev = (tokens[i - 1] ?? '').toLowerCase()
        if (!t || !/\d/.test(t) || t.length < 2) continue
        // „z dnia 12-03-2026”, „do faktury nr …”: to nie numer tej faktury
        if (DATE_RE.test(t) || prev === 'dnia' || prev === 'z') break
        if (/^(?:do|dotyczy|korygowanej)$/i.test(prev)) break
        return t.toUpperCase()
      }
    }
  }
  return null
}

/** Czy strona ma nagłówek faktury (dane stron, daty) */
export function hasInvoiceHeader(text: string): boolean {
  return HEADER_MARKERS.filter(r => r.test(text)).length >= 2
}

const normNumber = (n: string | null) =>
  n
    ? n
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '/')
        .replace(/\b0+(\d)/g, '$1')
    : null

/**
 * Podział stron (każda jako wiersze tekstu) na faktury. Zwraca null, gdy to nie jest plik zbiorczy
 * (mniej niż dwie faktury, brak warstwy tekstowej).
 */
export function splitInvoicePages(pages: string[][]): BundlePart[] | null {
  if (pages.length < MIN_BUNDLE_PARTS) return null
  const withText = pages.filter(p => p.join(' ').replace(/\s+/g, '').length > 80).length
  // Skan bez tekstu: podział tylko przez AI
  if (withText < pages.length / 2) return null
  const parts: BundlePart[] = []
  pages.forEach((lines, i) => {
    const text = lines.join('\n')
    const number = invoiceNumberIn(lines)
    const ksef = ksefNumberIn(text)
    const cur = parts[parts.length - 1]
    const head = !!number && hasInvoiceHeader(text)
    const otherNumber = head && (!cur || !cur.number || normNumber(cur.number) !== normNumber(number))
    const otherKsef = !!ksef && !!cur?.ksef && cur.ksef !== ksef
    if (!cur || otherNumber || otherKsef) {
      parts.push({ from: i + 1, to: i + 1, number: head ? number : null, ksef })
    } else {
      cur.to = i + 1
      if (!cur.ksef && ksef) cur.ksef = ksef
      if (!cur.number && head) cur.number = number
    }
  })
  const known = parts.filter(p => p.number || p.ksef).length
  if (parts.length < MIN_BUNDLE_PARTS || known < MIN_BUNDLE_PARTS) return null
  // Pierwsza „faktura” bez numeru (np. strona tytułowa, spis): dołączamy do następnej
  if (!parts[0].number && !parts[0].ksef && parts.length > 1) {
    parts[1].from = parts[0].from
    parts.shift()
  }
  return parts.length >= MIN_BUNDLE_PARTS ? parts : null
}

/** Zakres stron do opisu („3” albo „3-4”) */
export function pagesLabel(p: Pick<BundlePart, 'from' | 'to'>): string {
  return p.from === p.to ? String(p.from) : `${p.from}-${p.to}`
}

/** Podział z odpowiedzi AI (skan): poprawne, rozłączne zakresy pokrywające kolejne strony. */
export function partsFromAi(
  list: { from?: unknown; to?: unknown; number?: unknown }[],
  pageCount: number,
): BundlePart[] | null {
  const parts: BundlePart[] = []
  for (const r of list) {
    const from = Number(r.from)
    const to = Number(r.to)
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > pageCount) return null
    const prev = parts[parts.length - 1]
    if (prev && from !== prev.to + 1) return null
    if (!prev && from !== 1) return null
    parts.push({
      from,
      to,
      number: typeof r.number === 'string' && r.number.trim() ? r.number.trim().slice(0, 100) : null,
      ksef: null,
    })
  }
  if (!parts.length || parts[parts.length - 1].to !== pageCount) return null
  return parts.length >= MIN_BUNDLE_PARTS ? parts : null
}

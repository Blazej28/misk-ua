import { hasCompanyCodeLength } from '@/lib/country/ua/ids'
/**
 * Dopasowanie faktury ze zdjęcia (WhatsApp, „Moje dokumenty”) do faktury w aplikacji albo w KSeF – bez zależności serwerowych.
 *
 * Ta sama faktura = ten sam numer (po ujednoliceniu zapisu) i zgodny kontrahent (NIP) albo kwota brutto.
 * Numer bez roku („512”) wymaga zgodności NIP-u lub kwoty, żeby nie złapać faktury z innego roku.
 */

/** Ujednolicony numer faktury: wielkie litery, separatory → „/”, bez zer wiodących w liczbach („FV 0512/2026” → „FV/512/2026”). */
export function normInvoiceNumber(raw: string | null | undefined): string | null {
  if (!raw) return null
  const t = raw
    .toUpperCase()
    .replace(/^\s*(?:FAKTURA(?:\s+VAT)?|NR|NUMER)\b[\s.:]*/g, '')
    .replace(/^\s*NR\b[\s.:]*/g, '')
  const parts = t
    .split(/[^A-Z0-9]+/)
    .filter(Boolean)
    .map(p => (/^\d+$/.test(p) ? String(Number(p)) : p))
  return parts.length ? parts.join('/') : null
}

/** Najdłuższa liczba w numerze bez roku (do zawężenia zapytania): „512/2026” → „512”. */
export function numberSearchPart(raw: string | null | undefined): string | null {
  const n = normInvoiceNumber(raw)
  if (!n) return null
  const nums = n.split('/').filter(p => /^\d+$/.test(p) && !/^20\d\d$/.test(p))
  if (!nums.length) return n.split('/').find(p => /^\d+$/.test(p)) ?? null
  return nums.sort((a, b) => b.length - a.length)[0]
}

const cleanNip = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '').replace(/^(?:48)?(\d{10})$/, '$1')

export interface InvoiceKey {
  number: string | null | undefined
  nip?: string | null
  gross?: number | string | null
}

export function sameInvoice(a: InvoiceKey, b: InvoiceKey): boolean {
  const na = normInvoiceNumber(a.number)
  const nb = normInvoiceNumber(b.number)
  if (!na || !nb || na !== nb) return false
  const nipA = cleanNip(a.nip)
  const nipB = cleanNip(b.nip)
  const nipKnown = hasCompanyCodeLength(nipA) && hasCompanyCodeLength(nipB)
  if (nipKnown && nipA !== nipB) return false
  const ga = a.gross === null || a.gross === undefined || a.gross === '' ? null : Number(a.gross)
  const gb = b.gross === null || b.gross === undefined || b.gross === '' ? null : Number(b.gross)
  const grossKnown = ga !== null && gb !== null && Number.isFinite(ga) && Number.isFinite(gb)
  // Kwota z odczytu zdjęcia bywa zaokrąglona inaczej (308,10 na papierze, 308,12 w programie) – tolerancja 1 zł
  if (nipKnown) return !grossKnown || Math.abs(ga! - gb!) <= Math.max(1, Math.abs(gb!) * 0.02)
  if (grossKnown) return Math.abs(ga! - gb!) <= 1
  // Bez NIP-u i kwoty tylko pełny numer z rokiem
  return /\/20\d\d$|^20\d\d\//.test(na)
}

/** Etykieta powiązania na liście „Moje dokumenty”. */
export function linkLabel(link: { duplicate?: boolean; ksefNumber?: string | null; salesNumber?: string | null; salesDraft?: boolean }): string | null {
  if (link.duplicate) return 'Wysłana drugi raz (dubel) – liczy się pierwszy egzemplarz'
  if (link.ksefNumber) return `Jest w KSeF${link.ksefNumber ? ` (${link.ksefNumber})` : ''} – ważniejsza jest wersja z KSeF, zdjęcie zostaje w historii`
  if (link.salesDraft) return 'Szkic faktury sprzedaży czeka na zatwierdzenie'
  if (link.salesNumber) return `W Fakturach jako ${link.salesNumber}`
  return null
}

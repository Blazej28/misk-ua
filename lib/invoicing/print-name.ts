/**
 * Nazwa pliku PDF faktury przy „Drukuj / zapisz PDF”: przeglądarka bierze ją z tytułu strony,
 * więc na czas drukowania ustawiamy tytuł „FV-1-11-2026_Przykład Usługi Budowlane”.
 */

const LEGAL_FORM =
  /\b(sp(ółka|olka)?\.?\s*z\s*o\.?\s*o\.?|sp\.?\s*k\.?|sp\.?\s*j\.?|s\.?\s*a\.?|s\.?\s*c\.?|spółka (cywilna|jawna|komandytowa|akcyjna)|p\.?p\.?h\.?u\.?|p\.?h\.?u\.?|f\.?h\.?u\.?|p\.?u\.?h\.?)(?=\s|$|[,.])/gi

/** Usuwa znaki niedozwolone w nazwach plików (Windows / macOS) i zbędne spacje. */
export function safeFilePart(s: string | null | undefined): string {
  return String(s ?? '')
    .replace(/[\\/]+/g, '-')
    .replace(/[:*?"<>|„”“«»'`\u0000-\u001f]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
}

/** Krótka nazwa kontrahenta do pliku: bez formy prawnej, najwyżej 3 słowa / 40 znaków. */
export function shortPartyName(name: string | null | undefined): string {
  const clean = safeFilePart(
    String(name ?? '')
      .replace(LEGAL_FORM, ' ')
      .replace(/[,;]+/g, ' '),
  )
  const words = clean.split(' ').filter(Boolean).slice(0, 3).join(' ')
  return words.length > 40 ? words.slice(0, 40).trim() : words
}

/** „FV/1/11/2026” + „Przykład Usługi Budowlane Jan Kowalski” → „FV-1-11-2026_Przykład Usługi Budowlane”. */
export function invoiceFileName(number: string | null | undefined, party: string | null | undefined): string {
  const nr = safeFilePart(number) || 'Faktura'
  const who = shortPartyName(party)
  return who ? `${nr}_${who}` : nr
}

/** Drukuje stronę z tytułem = nazwą pliku PDF, potem przywraca poprzedni tytuł. */
export function printWithFileName(fileName: string) {
  if (typeof window === 'undefined') return
  const prev = document.title
  const restore = () => {
    document.title = prev
    window.removeEventListener('afterprint', restore)
  }
  window.addEventListener('afterprint', restore)
  document.title = fileName
  window.print()
}

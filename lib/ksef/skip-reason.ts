/**
 * „Nie wysyłaj do KSeF”. Od 1 stycznia 2027 kończy się okres przejściowy i obowiązek wystawiania faktur
 * w KSeF (art. 106ga ust. 1 ustawy o VAT) obejmuje wszystkich, więc fakturę z datą wystawienia od 2027 można pominąć
 * tylko z powodem. Wyjątki ustawowe (art. 106ga ust. 2, t.j. Dz.U. 2026 poz. 1263) to m.in.: faktura dla osoby fizycznej
 * nieprowadzącej działalności (pkt 4), sprzedawca bez siedziby i stałego miejsca działalności w Polsce (pkt 1–2),
 * procedury szczególne OSS/IOSS (pkt 3), przypadki z rozporządzenia (pkt 5), zwolnienie z art. 113a (pkt 6).
 * Faktura dla konsumenta (nabywca bez NIP i bez identyfikatora) – powód nie jest wymagany.
 */
export const KSEF_ALL_FROM = '2027-01-01'
export const KSEF_SKIP_REASON_MIN = 5
export const KSEF_SKIP_REASON_MAX = 500

export function ksefSkipNeedsReason(issueDate: string | null | undefined, consumer = false): boolean {
  return !consumer && !!issueDate && String(issueDate).slice(0, 10) >= KSEF_ALL_FROM
}

/** Oczyszczony powód albo błąd do pokazania użytkownikowi. */
export function checkKsefSkipReason(
  issueDate: string | null | undefined,
  reason: unknown,
  consumer = false,
): { reason: string | null; error: string | null } {
  const r = typeof reason === 'string' ? reason.replace(/\s+/g, ' ').trim().slice(0, KSEF_SKIP_REASON_MAX) : ''
  if (ksefSkipNeedsReason(issueDate, consumer) && r.length < KSEF_SKIP_REASON_MIN)
    return {
      reason: null,
      error:
        'Od 1 stycznia 2027 faktury dla firm wystawia się w KSeF. Aby nie wysyłać tej faktury, podaj powód (np. wyjątek z art. 106ga ust. 2 ustawy o VAT albo faktura archiwalna).',
    }
  return { reason: r || null, error: null }
}

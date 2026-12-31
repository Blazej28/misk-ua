/**
 * Kiedy wystawioną fakturę sprzedaży można jeszcze zmienić albo usunąć.
 * Wspólne dla API, ekranów i wyzwalacza w bazie (scripts/372-wystawiona-faktura-tylko-korekta.sql i 396-akceptacja-wyslanej-faktury.sql – te same reguły).
 *
 * Wystawiona faktura poszła do nabywcy (PDF, e-mail, link, KSeF) – zmiany kwot, pozycji, dat i nabywcy robi się
 * fakturą korygującą, a fakturę spoza KSeF można anulować. Wyjątki, w których faktura jeszcze „nie wyszła”:
 * - KSeF ją odrzucił albo wysyłka skończyła się błędem (rejected / error) – poprawka i ponowna wysyłka,
 * - czeka na akceptację albo akceptujący ją odrzucił (ścieżka akceptacji przed KSeF) i nie została jeszcze wysłana
 * nabywcy e-mailem ani udostępniona linkiem,
 * - to zapis faktury wystawionej poza MiSK, przepisanej ze zdjęcia (poprawka odczytu).
 */

/** Faktura po wysłaniu do KSeF (lub w trakcie) nie może być już zmieniana – tylko korygowana. */
export const LOCKED_KSEF_STATUSES = ['queued', 'sending', 'processing', 'accepted']

export interface InvoiceLockInput {
  status: string
  ksef_status?: unknown
  approval_status?: unknown
  /** kiedy MiSK wysłał fakturę e-mailem (po wysyłce akceptacja nie otwiera jej do zmian) */
  last_emailed_at?: unknown
  /** publiczny link do faktury (nabywca mógł ją już zobaczyć) – w bazie share_token, w odpowiedzi API `shared` */
  share_token?: unknown
  shared?: unknown
  /** photo_kind z listy albo source_protocol.kind z faktury */
  photo_kind?: unknown
  source_protocol?: unknown
}

/** Czy fakturę można zmienić w formularzu albo usunąć. */
export function invoiceEditable(inv: InvoiceLockInput): boolean {
  if (inv.status === 'draft') return true
  if (inv.status !== 'issued') return false
  if (LOCKED_KSEF_STATUSES.includes(String(inv.ksef_status ?? ''))) return false
  if (['rejected', 'error'].includes(String(inv.ksef_status ?? ''))) return true
  // W akceptacji – tylko gdy faktura nie poszła jeszcze do nabywcy e-mailem (jak migracja 396)
  // Link do faktury też ją „wysyła”: wysłanie do akceptacji nie otwiera faktury udostępnionej linkiem (audyt S1-N03)
  if (
    ['pending', 'rejected'].includes(String(inv.approval_status ?? '')) &&
    !inv.last_emailed_at &&
    !inv.share_token &&
    !inv.shared
  )
    return true
  const sp = inv.source_protocol as { kind?: unknown } | null | undefined
  return (inv.photo_kind ?? sp?.kind) === 'photo'
}

export const ISSUED_LOCKED_ERROR =
  'Wystawionej faktury nie można zmieniać ani usuwać. Wystaw fakturę korygującą albo – gdy faktura nie trafiła do KSeF – anuluj ją.'

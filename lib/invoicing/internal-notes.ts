/**
 * Wewnętrzne notatki aplikacji, które kiedyś zapisywały się w polu „Uwagi” faktury
 * (a więc trafiały do stopki FA(3) w KSeF i na PDF dla nabywcy). Nie mogą wychodzić do klienta.
 * Informacja „faktura ze zdjęcia” jest teraz w `source_protocol.kind === 'photo'`.
 */
const INTERNAL_NOTES = ['Faktura wystawiona poza aplikacją, przepisana ze zdjęcia.']

/** Uwagi widoczne dla nabywcy (KSeF, PDF) – bez wewnętrznych notatek aplikacji. */
export function customerNotes(notes: string | null | undefined): string {
  let out = notes ?? ''
  for (const n of INTERNAL_NOTES) out = out.split(n).join('')
  return out.trim()
}

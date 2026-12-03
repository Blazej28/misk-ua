/**
 * Dostęp obsługi MiSK (superadmina) do cudzej firmy – cele z regulaminu § 10a.
 * Wspólne dla serwera i ekranów.
 */
export const SUPPORT_ACCESS_REASONS = {
  support_request: 'Pomoc na zgłoszenie klienta lub księgowej',
  bug: 'Usunięcie awarii lub błędu',
  security: 'Bezpieczeństwo Serwisu, wykrywanie nadużyć',
  legal: 'Obowiązek prawny lub żądanie organu',
  unspecified: 'Bez podanego powodu',
} as const

export type SupportAccessReason = keyof typeof SUPPORT_ACCESS_REASONS

/** Powody do wyboru w oknie wejścia (bez „bez podanego powodu”) */
export const SUPPORT_ACCESS_CHOICES = (Object.keys(SUPPORT_ACCESS_REASONS) as SupportAccessReason[]).filter(r => r !== 'unspecified')

export function supportAccessLabel(details: { source?: string; reason?: string; note?: string; previewed_user_name?: string } | null | undefined): string {
  const d = details ?? {}
  if (d.source === 'preview_as') return `Podgląd „jako użytkownik”${d.previewed_user_name ? `: ${d.previewed_user_name}` : ''} (tylko odczyt)`
  const label = d.reason && d.reason in SUPPORT_ACCESS_REASONS ? SUPPORT_ACCESS_REASONS[d.reason as SupportAccessReason] : 'Wejście do firmy (sprzed wymogu podania powodu)'
  return d.note ? `${label}: ${d.note}` : label
}

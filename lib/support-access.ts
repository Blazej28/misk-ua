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
export const SUPPORT_ACCESS_CHOICES = (Object.keys(SUPPORT_ACCESS_REASONS) as SupportAccessReason[]).filter(
  r => r !== 'unspecified',
)

/** Zmiany cudzego konta przez superadmina, zawsze zapisywane w „Dostępach firmy”. */
export type AccountChange = 'email' | 'phone' | '2fa_disabled'

export const ACCOUNT_CHANGE_LABELS: Record<AccountChange, string> = {
  email: 'zmiana adresu e-mail',
  phone: 'zmiana numeru telefonu',
  '2fa_disabled': 'wyłączenie weryfikacji dwuetapowej (2FA)',
}

/** Co superadmin przeczytał poza ekranami firmy (listy zbiorcze w panelu superadmina, pliki). */
export type SupportReadKind = 'miska' | 'whatsapp' | 'file'

export const SUPPORT_READ_LABELS: Record<SupportReadKind, string> = {
  miska: 'Odczyt pytań do MiSKi i jej odpowiedzi (panel administracji albo WhatsApp obsługi)',
  whatsapp: 'Odczyt rozmów WhatsApp (panel administracji)',
  file: 'Otwarcie pliku firmy',
}

export function supportAccessLabel(
  details:
    | {
        source?: string
        reason?: string
        note?: string
        previewed_user_name?: string
        editable?: unknown
        changes?: unknown
        what?: string
        target_name?: string | null
      }
    | null
    | undefined,
): string {
  const d = details ?? {}
  if (d.source === 'account_change') {
    const list = (Array.isArray(d.changes) ? d.changes : [])
      .map(c => ACCOUNT_CHANGE_LABELS[c as AccountChange])
      .filter(Boolean)
      .join(', ')
    return `Zmiana konta osoby${d.target_name ? ` ${d.target_name}` : ''}: ${list || 'dane konta'}`
  }
  if (d.source === 'read') return SUPPORT_READ_LABELS[d.what as SupportReadKind] ?? 'Odczyt danych firmy'
  if (d.source === 'server') return 'Wejście do danych firmy (zapis automatyczny, bez podanego powodu)'
  if (d.source === 'preview_as') {
    const who = d.previewed_user_name ? `: ${d.previewed_user_name}` : ''
    // Wpisy sprzed grudnia 2026 dotyczyły podglądu tylko do odczytu
    // Od 17.12.2026 z obowiązkowym powodem
    const why =
      d.reason && d.reason in SUPPORT_ACCESS_REASONS && d.reason !== 'unspecified'
        ? ` – ${SUPPORT_ACCESS_REASONS[d.reason as SupportAccessReason]}${d.note ? `: ${d.note}` : ''}`
        : ''
    return d.editable
      ? `Widok „jako użytkownik”${who} (widzi to samo co ta osoba, może wprowadzać zmiany)${why}`
      : `Podgląd „jako użytkownik”${who} (tylko odczyt)${why}`
  }
  const label =
    d.reason && d.reason in SUPPORT_ACCESS_REASONS
      ? SUPPORT_ACCESS_REASONS[d.reason as SupportAccessReason]
      : 'Wejście do firmy (sprzed wymogu podania powodu)'
  return d.note ? `${label}: ${d.note}` : label
}

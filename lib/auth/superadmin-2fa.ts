/**
 * Superadmin widzi wszystkie firmy wszystkich klientów, więc samo hasło to za mało.
 * Konto z rolą super_admin bez włączonej weryfikacji dwuetapowej (Ustawienia → Zmiana hasła → „Weryfikacja dwuetapowa”)
 * działa jak zwykłe konto (rola 'client'): widzi tylko firmy, do których naprawdę należy, i może włączyć 2FA.
 * Po włączeniu 2FA uprawnienia superadmina wracają od razu (rola liczona przy każdym żądaniu z bazy).
 * Od 21.12.2026 drugim krokiem może być też klucz dostępu (odcisk palca, Windows Hello – users.passkey_enabled_at):
 * przy logowaniu potwierdza się nim zamiast kodu (lib/auth/passkeys.ts). Tryb SA na WhatsAppie dalej wymaga kodu z aplikacji
 * (tam nie ma czym potwierdzić odcisku palca) – lib/whatsapp/superadmin.ts nie czyta passkey_enabled_at.
 *
 * Awaryjne wyłączenie (np. zgubiony telefon i kody zapasowe): zmienna MISK_SUPERADMIN_2FA=off w Vercelu.
 */

export const SUPERADMIN_FALLBACK_ROLE = 'client'

export function superAdminLockedWithout2fa(
  role: string,
  u: { totp_enabled_at?: unknown; totp_secret_enc?: unknown; passkey_enabled_at?: unknown },
  env: string | undefined = process.env.MISK_SUPERADMIN_2FA,
): boolean {
  if (role !== 'super_admin') return false
  if ((env ?? '').trim().toLowerCase() === 'off') return false
  return !hasSecondStep(u)
}

/** Czy konto ma drugi krok logowania: kod z aplikacji (2FA) albo klucz dostępu. */
export function hasSecondStep(u: {
  totp_enabled_at?: unknown
  totp_secret_enc?: unknown
  passkey_enabled_at?: unknown
}): boolean {
  return !!(u.totp_enabled_at && u.totp_secret_enc) || !!u.passkey_enabled_at
}

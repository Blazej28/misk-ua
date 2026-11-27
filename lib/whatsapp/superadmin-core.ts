/**
 * Tryb superadmina na WhatsAppie („SA …”) – czyste funkcje bez bazy (testowane w tests/whatsapp-superadmin.test.ts).
 */

/** Wiadomość zaczyna się od „SA” jako osobnego słowa (SA, SA:, Sa, sa ile firm…). „Sałatka”, „Sam” – nie. */
const SA_PREFIX = /^\s*sa(?=$|[\s:,.;!?\-–—])[\s:,.;!?\-–—]*/i

export function isSuperAdminCommand(text: string | null | undefined): boolean {
  return SA_PREFIX.test(text ?? '')
}

/** Treść pytania bez przedrostka „SA”. */
export function stripSuperAdminPrefix(text: string): string {
  return text.replace(SA_PREFIX, '').trim()
}

/** Numer telefonu w odpowiedzi: tylko końcówka (np. +48 *** *** 456). */
export function maskPhone(phone: string | null | undefined): string {
  const d = String(phone ?? '').replace(/\D/g, '')
  if (d.length < 6) return d ? '***' : '—'
  return `*** *** ${d.slice(-3)}`
}

/** Dzienny limit pytań w trybie SA (ochrona kosztów, gdyby ktoś przejął telefon). */
export const SA_DAILY_LIMIT = 150

/** Kolumna `route` w logu rozmów MiSKA dla trybu superadmina. */
export const SA_ROUTE = 'superadmin' as const

/** Treść zapisywana w historii WhatsApp zamiast pytania/odpowiedzi SA (pełna treść jest tylko w logu rozmów MiSKA). */
export const SA_REDACTED_IN = '[SA] pytanie superadmina – treść w Rozmowach z MiSKA'
export const SA_REDACTED_OUT = '[SA] odpowiedź dla superadmina – treść w Rozmowach z MiSKA'

/** Okres w dniach z parametru narzędzia (1–365, domyślnie 7). */
export function clampDays(v: unknown, def = 7): number {
  const n = Math.round(Number(v))
  if (!Number.isFinite(n) || n <= 0) return def
  return Math.min(365, n)
}

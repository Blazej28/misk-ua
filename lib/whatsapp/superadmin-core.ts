import { maskPesel } from '@/lib/security/pii'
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

/**
 * Wynik narzędzia trybu SA, zanim dostanie go model i WhatsApp (audyt T2-03): e-mail skrócony do „ja***@firma.pl”
 * (wystarcza, żeby poznać konto), PESEL i numery telefonów zakryte. Pełne dane są w panelu superadmina.
 */
export function maskSaOutput(text: string): string {
  return maskPesel(text)
    .replace(
      /([\p{L}\d._%+-]{1,64})@([\p{L}\d.-]+\.\p{L}{2,})/gu,
      (_, u: string, d: string) => `${u.slice(0, 2)}***@${d}`,
    )
    .replace(/(?<![\d.,-])(?:\+|00)?(?:48[ -]?)?\d{3}[ -]?\d{3}[ -]?\d{3}(?![\d.,-]*\d)/g, m => maskPhone(m))
}

/** Dzienny limit pytań w trybie SA (ochrona kosztów, gdyby ktoś przejął telefon). */
export const SA_DAILY_LIMIT = 150

/** Kolumna `route` w logu rozmów MiSKa dla trybu superadmina. */
export const SA_ROUTE = 'superadmin' as const

/** Treść zapisywana w historii WhatsApp zamiast pytania/odpowiedzi SA (pełna treść jest tylko w logu rozmów MiSKa). */
export const SA_REDACTED_IN = '[SA] pytanie superadmina – treść w Rozmowach z MiSKa'
export const SA_REDACTED_OUT = '[SA] odpowiedź dla superadmina – treść w Rozmowach z MiSKa'

/** Okres w dniach z parametru narzędzia (1–365, domyślnie 7). */
export function clampDays(v: unknown, def = 7): number {
  const n = Math.round(Number(v))
  if (!Number.isFinite(n) || n <= 0) return def
  return Math.min(365, n)
}

/**
 * Odblokowanie trybu SA kodem 2FA: „SA 123456” (kod z aplikacji uwierzytelniającej) albo „SA xxxxx-xxxxx”
 * (jednorazowy kod zapasowy). Bez odblokowania sam numer telefonu nie wystarcza – przejęty telefon lub karta SIM
 * nie daje dostępu do danych systemu.
 */
export const SA_UNLOCK_HOURS = 12
export const SA_UNLOCK_INTENT = 'wa_superadmin_odblokowanie'
export const SA_UNLOCK_FAIL_INTENT = 'wa_superadmin_zly_kod'
export const SA_LOCKED_INTENT = 'wa_superadmin_zablokowany'
/** Nieudanych prób kodu na godzinę – potem tryb SA odmawia do końca godziny. */
export const SA_UNLOCK_MAX_FAILS = 5
/** Intencje wpisów technicznych (odblokowanie, odmowa) – nie trafiają do historii rozmowy z modelem. */
export const SA_TECH_INTENTS: readonly string[] = [SA_UNLOCK_INTENT, SA_UNLOCK_FAIL_INTENT, SA_LOCKED_INTENT]

/** Kod 2FA z treści po „SA” (6 cyfr albo kod zapasowy xxxxx-xxxxx) albo null, gdy to zwykłe pytanie. */
export function saUnlockCode(question: string | null | undefined): string | null {
  const q = (question ?? '').trim()
  if (/^\d{3}\s?\d{3}$/.test(q)) return q.replace(/\s/g, '')
  if (/^[a-z0-9]{5}-?[a-z0-9]{5}$/i.test(q) && !/^\d+$/.test(q.replace('-', ''))) return q
  return null
}

export const SA_LOCKED_TEXT =
  `Tryb SA jest zablokowany. Wyślij „SA” i 6-cyfrowy kod z aplikacji uwierzytelniającej (np. SA 123456) – ` +
  `tryb będzie odblokowany na ${SA_UNLOCK_HOURS} godzin.`

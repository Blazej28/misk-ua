import { isCalendarDate } from '@/lib/dates/iso'
import { todayInPoland } from './status'

/**
 * Czyszczenie danych polisy z formularza przed zapisem do insurance_policies.
 * Formularz wysyła puste napisy ('') dla pustych dat i NaN dla pustych kwot, a baza
 * odrzuca '' w kolumnie DATE i NULL w kolumnach NOT NULL – stąd „Dodaj polisę” nie działało.
 */

export const POLICY_TYPES = ['oc_auto', 'ac_auto', 'oc_firm', 'life', 'property', 'health', 'other'] as const
export const PREMIUM_FREQUENCIES = ['monthly', 'quarterly', 'annual', 'one_time'] as const
const SOURCES = ['manual', 'whatsapp', 'upload', 'ai'] as const
const STATUSES = ['active', 'expiring_soon', 'expired', 'cancelled'] as const

const TEXT_FIELDS = [
  'policy_number',
  'insurer_name',
  'insured_object',
  'agent_name',
  'agent_phone',
  'agent_email',
  'notes',
  'document_name',
  'payment_confirmation_name',
] as const
const FILE_FIELDS = ['document_url', 'payment_confirmation_url'] as const
const DATE_FIELDS = {
  start_date: 'data początku',
  end_date: 'data końca',
  next_payment_date: 'data płatności',
} as const
/** Kolumny numeric(10,2) – większa kwota i tak nie zapisałaby się w bazie. */
const MAX_AMOUNT = 100_000_000

/** Ile dni ma użytkownik na dołączenie potwierdzenia płatności, gdy wybierze „później”. */
export const PAYMENT_CONFIRMATION_DAYS = 7

export function addDaysIso(iso: string, days: number) {
  return new Date(Date.parse(iso + 'T12:00:00Z') + days * 86_400_000).toISOString().slice(0, 10)
}

function text(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return s ? s : null
}
/** Kwota z formularza: puste = null, a błędny zapis to komunikat dla użytkownika (nigdy ciche 0). */
function money(v: unknown, label: string): { value: number | null; error?: string } {
  if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) return { value: null }
  const s = typeof v === 'number' || typeof v === 'string' ? String(v).replace(/\s/g, '').replace(',', '.') : ''
  const n = /^[+-]?\d+(\.\d*)?$/.test(s) ? Number(s) : NaN
  if (!Number.isFinite(n)) return { value: null, error: `${label}: wpisz kwotę liczbą, np. 1234,50` }
  if (n < 0) return { value: null, error: `${label} nie może być ujemna` }
  if (n >= MAX_AMOUNT) return { value: null, error: `${label}: kwota jest za duża` }
  return { value: Math.round(n * 100) / 100 }
}
/** Kolejność dat ochrony – przy edycji sprawdzana po połączeniu zmian z zapisaną polisą. */
export function policyDatesError(start: unknown, end: unknown): string | undefined {
  return start && end && String(end) < String(start)
    ? 'Data końca polisy nie może być wcześniejsza niż data początku'
    : undefined
}
function oneOf<T extends readonly string[]>(v: unknown, list: T): T[number] | null {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T[number]) : null
}

export type PolicyFields = Record<string, string | number | boolean | null>

/**
 * Plik polisy / potwierdzenia: tylko plik tej firmy w prywatnym Blob (/api/files/documents/<firma>/...),
 * żeby nie dało się podpiąć cudzego pliku. Bez znanej firmy przyjmujemy dowolny plik z /api/files/documents/.
 */
export function cleanFileUrl(v: unknown, companyId?: string | null): string | null {
  const s = text(v)
  if (!s || s.includes('..')) return null
  const prefix = companyId ? `/api/files/documents/${companyId}/` : '/api/files/documents/'
  return s.startsWith(prefix) ? s : null
}

/**
 * Zwraca tylko znane pola w poprawnej postaci. `partial` = edycja (pomija pola, których nie ma w żądaniu).
 */
export function cleanPolicyInput(
  body: Record<string, unknown>,
  partial = false,
  companyId?: string | null,
): { fields: PolicyFields; error?: string } {
  const out: PolicyFields = {}
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k)

  for (const k of TEXT_FIELDS) if (!partial || has(k)) out[k] = text(body[k])
  for (const [k, label] of Object.entries(DATE_FIELDS)) {
    if (partial && !has(k)) continue
    const raw = body[k]
    const empty = raw === null || raw === undefined || (typeof raw === 'string' && !raw.trim())
    out[k] = empty ? null : text(raw)
    if (!empty && !isCalendarDate(out[k])) return { fields: out, error: `Nieprawidłowa ${label} – nie ma takiego dnia` }
  }
  for (const k of FILE_FIELDS) {
    if (partial && !has(k)) continue
    out[k] = cleanFileUrl(body[k], companyId)
    if (text(body[k]) && !out[k]) return { fields: out, error: 'Nieprawidłowy plik — dodaj go ponownie' }
  }
  if (!partial || has('payment_confirmation_url'))
    out.payment_confirmed_at = out.payment_confirmation_url ? new Date().toISOString() : null
  if (out.document_url === null && (!partial || has('document_url'))) out.document_name = null
  if (out.payment_confirmation_url === null && (!partial || has('payment_confirmation_url')))
    out.payment_confirmation_name = null

  if (!partial || has('premium_amount')) {
    const premium = money(body.premium_amount, 'Składka')
    if (premium.error) return { fields: out, error: premium.error }
    out.premium_amount = premium.value ?? 0
  }
  if (!partial || has('next_payment_amount')) {
    const next = money(body.next_payment_amount, 'Kwota następnej płatności')
    if (next.error) return { fields: out, error: next.error }
    out.next_payment_amount = next.value
  }
  if (!partial || has('policy_type')) out.policy_type = oneOf(body.policy_type, POLICY_TYPES)
  if (!partial || has('premium_frequency'))
    out.premium_frequency = oneOf(body.premium_frequency, PREMIUM_FREQUENCIES) ?? 'annual'
  if (!partial || has('source')) out.source = oneOf(body.source, SOURCES) ?? 'manual'
  if (has('status')) out.status = oneOf(body.status, STATUSES) ?? 'active'
  if (!partial || has('reminders_enabled')) out.reminders_enabled = body.reminders_enabled === false ? false : true

  // Brak daty początku: przyjmij dzisiejszą (formularz klienta pyta tylko o datę końca)
  if (!partial && !out.start_date) out.start_date = todayInPoland()

  const missing: string[] = []
  if ((!partial || has('policy_number')) && !out.policy_number) missing.push('numer polisy')
  if ((!partial || has('policy_type')) && !out.policy_type) missing.push('typ polisy')
  if ((!partial || has('insurer_name')) && !out.insurer_name) missing.push('ubezpieczyciel')
  if ((!partial || has('end_date')) && !out.end_date) missing.push('data końca polisy')
  if (partial && has('start_date') && !out.start_date) missing.push('data początku')
  if (missing.length) return { fields: out, error: `Uzupełnij: ${missing.join(', ')}` }

  // Nowa polisa z formularza: plik z potwierdzeniem płatności jest wymagany,
  // albo użytkownik dołączy go później — wtedy ma 7 dni i codziennie dostaje przypomnienie
  if (!partial && !out.payment_confirmation_url) {
    if (body.payment_later !== true) {
      return { fields: out, error: 'Dołącz potwierdzenie przelewu z banku albo zaznacz „Dołączę później (do 7 dni)”' }
    }
    out.payment_due_date = addDaysIso(todayInPoland(), PAYMENT_CONFIRMATION_DAYS)
  }

  return { fields: out, error: policyDatesError(out.start_date, out.end_date) }
}

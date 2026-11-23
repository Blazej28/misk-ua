/**
 * Czyszczenie danych polisy z formularza przed zapisem do insurance_policies.
 * Formularz wysyła puste napisy ('') dla pustych dat i NaN dla pustych kwot, a baza
 * odrzuca '' w kolumnie DATE i NULL w kolumnach NOT NULL – stąd „Dodaj polisę” nie działało.
 */

export const POLICY_TYPES = ['oc_auto', 'ac_auto', 'oc_firm', 'life', 'property', 'health', 'other'] as const
export const PREMIUM_FREQUENCIES = ['monthly', 'quarterly', 'annual', 'one_time'] as const
const SOURCES = ['manual', 'whatsapp', 'upload', 'ai'] as const
const STATUSES = ['active', 'expiring_soon', 'expired', 'cancelled'] as const

const TEXT_FIELDS = ['policy_number', 'insurer_name', 'insured_object', 'agent_name', 'agent_phone', 'agent_email', 'document_url', 'notes'] as const
const DATE_FIELDS = ['start_date', 'end_date', 'next_payment_date'] as const

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function text(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return s ? s : null
}
function date(v: unknown): string | null {
  const s = text(v)
  if (!s || !DATE_RE.test(s)) return null
  return Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()) ? null : s
}
function money(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}
function oneOf<T extends readonly string[]>(v: unknown, list: T): T[number] | null {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T[number]) : null
}

export type PolicyFields = Record<string, string | number | boolean | null>

/**
 * Zwraca tylko znane pola w poprawnej postaci. `partial` = edycja (pomija pola, których nie ma w żądaniu).
 */
export function cleanPolicyInput(body: Record<string, unknown>, partial = false): { fields: PolicyFields; error?: string } {
  const out: PolicyFields = {}
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k)

  for (const k of TEXT_FIELDS) if (!partial || has(k)) out[k] = text(body[k])
  for (const k of DATE_FIELDS) if (!partial || has(k)) out[k] = date(body[k])

  if (!partial || has('premium_amount')) out.premium_amount = money(body.premium_amount) ?? 0
  if (!partial || has('next_payment_amount')) out.next_payment_amount = money(body.next_payment_amount)
  if (!partial || has('policy_type')) out.policy_type = oneOf(body.policy_type, POLICY_TYPES)
  if (!partial || has('premium_frequency')) out.premium_frequency = oneOf(body.premium_frequency, PREMIUM_FREQUENCIES) ?? 'annual'
  if (!partial || has('source')) out.source = oneOf(body.source, SOURCES) ?? 'manual'
  if (has('status')) out.status = oneOf(body.status, STATUSES) ?? 'active'
  if (!partial || has('reminders_enabled')) out.reminders_enabled = body.reminders_enabled === false ? false : true

  // Brak daty początku: przyjmij dzisiejszą (formularz klienta pyta tylko o datę końca)
  if (!partial && !out.start_date) out.start_date = new Date().toISOString().slice(0, 10)

  const missing: string[] = []
  if ((!partial || has('policy_number')) && !out.policy_number) missing.push('numer polisy')
  if ((!partial || has('policy_type')) && !out.policy_type) missing.push('typ polisy')
  if ((!partial || has('insurer_name')) && !out.insurer_name) missing.push('ubezpieczyciel')
  if ((!partial || has('end_date')) && !out.end_date) missing.push('data końca polisy')
  if (partial && has('start_date') && !out.start_date) missing.push('data początku')
  if (missing.length) return { fields: out, error: `Uzupełnij: ${missing.join(', ')}` }

  if (out.start_date && out.end_date && String(out.end_date) < String(out.start_date)) {
    return { fields: out, error: 'Data końca polisy nie może być wcześniejsza niż data początku' }
  }
  return { fields: out }
}

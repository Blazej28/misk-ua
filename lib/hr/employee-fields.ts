import { birthDateFromPesel } from '@/lib/hr/pesel'
/**
 * Pola pracownika, które można zapisać z formularza. Wszystko inne
 * (id, firma, autor, daty systemowe) ustawia serwer.
 */
export const EMPLOYEE_TEXT_FIELDS = [
  'first_name',
  'last_name',
  'email',
  'phone',
  'pesel',
  'position',
  'department',
  'street_address',
  'city',
  'postal_code',
  'notes',
  'zus_pension_right',
  'zus_disability',
  'fp_relief',
  'id_doc_type',
  'id_doc_number',
  'education',
  'nip',
  'bank_account',
] as const

export const EMPLOYEE_DATE_FIELDS = ['hire_date', 'birth_date', 'fp_relief_until'] as const

/** Ustawienia płacowe osoby (przełączniki). */
export const EMPLOYEE_BOOL_FIELDS = [
  'pit2',
  'ppk',
  'elevated_costs',
  'youth_relief',
  'student',
  'voluntary_sickness',
] as const

export const EMPLOYEE_STATUSES = ['active', 'on_leave', 'terminated', 'suspended'] as const
export const EMPLOYEE_CONTRACT_TYPES = ['employment_contract', 'civil_law', 'task_order', 'b2b', 'other'] as const

export type EmployeeInput = Record<string, string | boolean | null>

/** Zwraca oczyszczone dane albo komunikat błędu. `partial` dla edycji. */
export function sanitizeEmployeeInput(
  body: unknown,
  { partial = false }: { partial?: boolean } = {},
): { data: EmployeeInput } | { error: string } {
  const src = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const out: EmployeeInput = {}

  for (const key of EMPLOYEE_TEXT_FIELDS) {
    if (!(key in src)) continue
    const v = src[key]
    const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim()
    out[key] = s === '' ? null : s
  }
  for (const key of EMPLOYEE_DATE_FIELDS) {
    if (!(key in src)) continue
    const v = typeof src[key] === 'string' ? (src[key] as string).trim() : ''
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: 'Nieprawidłowa data' }
    out[key] = v || null
  }
  for (const key of EMPLOYEE_BOOL_FIELDS) {
    if (key in src) out[key] = src[key] === true || src[key] === 'true'
  }
  // pola ZUS: tylko dozwolone wartości
  const allowed: Record<string, string[]> = {
    zus_pension_right: ['1', '2'],
    zus_disability: ['1', '2', '3'],
    fp_relief: ['unemployed_50', 'after_parental', 'under_30'],
    id_doc_type: ['1', '2'],
    education: ['vocational', 'secondary_vocational', 'secondary_general', 'post_secondary', 'higher'],
  }
  for (const [k, vals] of Object.entries(allowed))
    if (k in out && out[k] !== null && !vals.includes(out[k] as string)) out[k] = null
  if (out.nip)
    out.nip = (out.nip as string)
      .replace(/[^\dA-Za-z]/g, '')
      .toUpperCase()
      .slice(0, 20)
  if (out.bank_account) out.bank_account = (out.bank_account as string).replace(/\s+/g, ' ').trim().slice(0, 40)
  if (out.id_doc_number) out.id_doc_number = (out.id_doc_number as string).replace(/\s/g, '').toUpperCase().slice(0, 20)
  if ('status' in src) {
    if (!EMPLOYEE_STATUSES.includes(src.status as never)) return { error: 'Nieprawidłowy status' }
    out.status = src.status as string
  }
  if ('contract_type' in src) {
    if (!EMPLOYEE_CONTRACT_TYPES.includes(src.contract_type as never)) return { error: 'Nieprawidłowy rodzaj umowy' }
    out.contract_type = src.contract_type as string
  }

  if (!partial || 'first_name' in src) {
    if (!out.first_name) return { error: 'Podaj imię' }
  }
  if (!partial || 'last_name' in src) {
    if (!out.last_name) return { error: 'Podaj nazwisko' }
  }
  if (out.pesel && !/^\d{11}$/.test(out.pesel as string)) return { error: 'PESEL musi mieć 11 cyfr' }
  // Brak daty urodzenia przy zapisie → bierzemy ją z PESEL.
  if (out.pesel && !out.birth_date && (!partial || 'birth_date' in src)) {
    out.birth_date = birthDateFromPesel(out.pesel as string)
  }
  if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email as string)) return { error: 'Nieprawidłowy e-mail' }

  return { data: out }
}

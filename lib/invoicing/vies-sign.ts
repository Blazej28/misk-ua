import { createHmac, timingSafeEqual } from 'node:crypto'
import { getSessionSecret } from '@/lib/auth/session-token'

/**
 * Podpis wyniku sprawdzenia w VIES (A-L5, przegląd 15.12). Wynik (status, numer zapytania, nazwa) trafia do
 * faktury z formularza, więc bez podpisu dało się wpisać „valid” i dowolny numer zapytania bez sprawdzenia.
 * /api/invoicing/vies zwraca `sig`, a zapis faktury przyjmuje pola VIES tylko z poprawnym podpisem
 * (albo bez zmian względem faktury zapisanej wcześniej).
 */
export interface ViesFields {
  vies_status?: string | null
  vies_checked_at?: string | null
  vies_request_id?: string | null
  vies_name?: string | null
  vies_address?: string | null
}

const KEYS = ['vies_status', 'vies_checked_at', 'vies_request_id', 'vies_name', 'vies_address'] as const
const norm = (v: unknown) => (typeof v === 'string' ? v : '')

function payload(f: ViesFields, country: string, number: string): string {
  return JSON.stringify([...KEYS.map(k => norm(f[k])), country.toUpperCase().trim(), number.replace(/\s/g, '')])
}

export function signVies(f: ViesFields, country: string, number: string): string {
  return createHmac('sha256', `vies:${getSessionSecret()}`)
    .update(payload(f, country, number))
    .digest('base64url')
}

export function viesSigValid(f: ViesFields, country: string, number: string, sig: unknown): boolean {
  if (typeof sig !== 'string' || !sig) return false
  const a = Buffer.from(sig)
  const b = Buffer.from(signVies(f, country, number))
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Pola VIES z formularza: zostają, gdy podpisane albo takie same jak w zapisanej fakturze; inaczej puste. */
export function trustedViesFields(
  input: ViesFields & { vies_sig?: unknown; buyer_eu_code?: unknown; buyer_tax_id?: unknown },
  stored?: Record<string, unknown> | null,
): ViesFields {
  const has = KEYS.some(k => norm(input[k]))
  if (!has) return Object.fromEntries(KEYS.map(k => [k, input[k] ?? null])) as ViesFields
  const country = norm(input.buyer_eu_code)
  const number = norm(input.buyer_tax_id)
  if (viesSigValid(input, country, number, input.vies_sig)) return input
  if (stored && KEYS.every(k => norm(input[k]) === norm(stored[k])))
    return Object.fromEntries(KEYS.map(k => [k, stored[k] ?? null])) as ViesFields
  return Object.fromEntries(KEYS.map(k => [k, null])) as ViesFields
}

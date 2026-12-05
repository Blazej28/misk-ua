import { normalizePhone } from '@/lib/phone'

/**
 * Numer telefonu w Ukrainie → E.164 (+380XXXXXXXXX).
 * Przyjmuje „050 123 45 67”, „50 123 45 67”, „380501234567” i numery z „+” (także zagraniczne).
 */
export function normalizeUaPhone(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const s = input.trim().replace(/[\s\-().]/g, '')
  if (!s) return null
  if (s.startsWith('+') || s.startsWith('00')) return normalizePhone(s)
  if (!/^\d+$/.test(s)) return null
  if (s.length === 10 && s.startsWith('0')) return `+380${s.slice(1)}`
  if (s.length === 9) return `+380${s}`
  if (s.length === 12 && s.startsWith('380')) return `+${s}`
  return null
}

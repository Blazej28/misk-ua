/**
 * Numery telefonów (WhatsApp) w jednym formacie E.164, np. +48600123456.
 * Polski numer bez kierunkowego (9 cyfr) dostaje +48. Zwraca null dla niepoprawnego numeru.
 */
export function normalizePhone(input: unknown): string | null {
  if (typeof input !== 'string') return null
  let s = input.trim().replace(/^whatsapp:/i, '')
  if (!s) return null
  s = s.replace(/[\s\-().]/g, '')
  if (s.startsWith('00')) s = '+' + s.slice(2)
  if (!/^\+?\d+$/.test(s)) return null
  const digits = s.replace('+', '')
  if (!s.startsWith('+')) {
    if (digits.length === 9) return `+48${digits}`
    if (digits.length === 11 && digits.startsWith('48')) return `+${digits}`
    return null
  }
  if (digits.length < 8 || digits.length > 15) return null
  return `+${digits}`
}

/** Warianty zapisu numeru w bazie (stare wpisy mogły być bez „+”). */
export function phoneVariants(e164: string): string[] {
  const d = e164.replace('+', '')
  const v = [e164, d]
  if (d.startsWith('48') && d.length === 11) v.push(d.slice(2))
  return v
}

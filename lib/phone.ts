/** Numer kierunkowy kraju tej wersji programu (UA). */
export const HOME_CC = '380'

/**
 * Numery telefonów (WhatsApp) w jednym formacie E.164, np. +380671234567.
 * Numer krajowy (UA) bez kierunkowego – 9 cyfr albo 10 cyfr z 0 na początku – dostaje +380.
 * Numer z kierunkowym bez „+” (380… albo polski 48…) też jest przyjmowany. Zwraca null dla niepoprawnego numeru.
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
    if (digits.length === 9) return `+${HOME_CC}${digits}`
    if (digits.length === 10 && digits.startsWith('0')) return `+${HOME_CC}${digits.slice(1)}`
    if (digits.length === 12 && digits.startsWith(HOME_CC)) return `+${digits}`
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
  // Stare wpisy numeru krajowego bez kierunkowego: 9 cyfr albo z 0 na początku
  if (d.startsWith(HOME_CC) && d.length === HOME_CC.length + 9)
    v.push(d.slice(HOME_CC.length), '0' + d.slice(HOME_CC.length))
  return v
}

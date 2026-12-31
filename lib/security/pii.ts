/**
 * Maskowanie danych osobowych w tekście wysyłanym do modeli AI (RODO: minimalizacja danych).
 * PESEL nie jest potrzebny do odczytu faktur ani wyciągów, więc zamieniamy go na „[PESEL]”.
 * Maskujemy tylko 11 cyfr z poprawną sumą kontrolną PESEL, stojące osobno (nie fragment numeru konta).
 */

import { isValidPesel as peselChecksum } from '@/lib/country/pl/identifiers'

export function isValidPesel(s: string): boolean {
  if (!/^\d{11}$/.test(s)) return false
  const d = s.split('').map(Number)
  const month = d[2] * 10 + d[3]
  if (month % 20 < 1 || month % 20 > 12) return false
  const day = d[4] * 10 + d[5]
  if (day < 1 || day > 31) return false
  return peselChecksum(s)
}

export function maskPesel(text: string): string {
  return text.replace(/(?<![\d-])\d{11}(?![\d-])/g, m => (isValidPesel(m) ? '[PESEL]' : m))
}

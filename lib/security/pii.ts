/**
 * Maskowanie danych osobowych w tekście wysyłanym do modeli AI (RODO: minimalizacja danych).
 * PESEL nie jest potrzebny do odczytu faktur ani wyciągów, więc zamieniamy go na „[PESEL]”.
 * Maskujemy tylko 11 cyfr z poprawną sumą kontrolną PESEL, stojące osobno (nie fragment numeru konta).
 */

const WEIGHTS = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3]

export function isValidPesel(s: string): boolean {
  if (!/^\d{11}$/.test(s)) return false
  const d = s.split('').map(Number)
  const month = d[2] * 10 + d[3]
  if (month % 20 < 1 || month % 20 > 12) return false
  const day = d[4] * 10 + d[5]
  if (day < 1 || day > 31) return false
  const sum = WEIGHTS.reduce((acc, w, i) => acc + w * d[i], 0)
  return (10 - (sum % 10)) % 10 === d[10]
}

export function maskPesel(text: string): string {
  return text.replace(/(?<![\d-])\d{11}(?![\d-])/g, m => (isValidPesel(m) ? '[PESEL]' : m))
}

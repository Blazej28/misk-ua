/** Numer w formacie +380…: dodaje +380 do numerów krajowych (UA: 9 cyfr albo 10 z 0 na początku). Zwraca null, gdy numer jest zły. */
export function normalizePhone(v: unknown): string | null {
  const raw = String(v ?? '').replace(/[\s()-]/g, '')
  if (/^\d{9}$/.test(raw)) return `+380${raw}`
  if (/^0\d{9}$/.test(raw)) return `+380${raw.slice(1)}`
  if (/^380\d{9}$/.test(raw)) return `+${raw}`
  if (/^00\d{8,15}$/.test(raw)) return `+${raw.slice(2)}`
  if (/^\+\d{8,15}$/.test(raw)) return raw
  return null
}

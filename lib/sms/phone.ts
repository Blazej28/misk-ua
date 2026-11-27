/** Numer w formacie +48…: dodaje +48 do 9-cyfrowych polskich numerów. Zwraca null, gdy numer jest zły. */
export function normalizePhone(v: unknown): string | null {
  const raw = String(v ?? '').replace(/[\s()-]/g, '')
  if (/^\d{9}$/.test(raw)) return `+48${raw}`
  if (/^00\d{8,15}$/.test(raw)) return `+${raw.slice(2)}`
  if (/^\+\d{8,15}$/.test(raw)) return raw
  return null
}

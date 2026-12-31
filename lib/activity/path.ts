/**
 * Wspólne dla przeglądarki i serwera: ujednolicenie ścieżki panelu do statystyk.
 * Identyfikatory w adresie (uuid, liczby, długie kody) zamieniamy na „:id”,
 * żeby np. każda faktura nie była osobnym panelem.
 */
export function normalizeActivityPath(raw: string): string | null {
  const path = (raw || '').split(/[?#]/)[0]
  if (!path.startsWith('/')) return null
  const segs = path
    .split('/')
    .filter(Boolean)
    .slice(0, 6)
    .map(s => {
      let seg = s
      try {
        seg = decodeURIComponent(s)
      } catch {}
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return ':id'
      if (/\d/.test(seg) && seg.length >= 6) return ':id'
      if (/^\d+$/.test(seg)) return ':id'
      if (seg.length > 40) return ':id'
      return seg.toLowerCase().replace(/[^a-z0-9\-_.:ąćęłńóśźż]/g, '')
    })
    .filter(Boolean)
  return '/' + segs.join('/')
}

/** Nazwa zakładki: bez liczników na końcu („Faktury 12” → „Faktury”), maks. 120 znaków. */
export function normalizeTabLabel(raw: string | null | undefined): string {
  return (raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(\s+\(?\d+\)?)+$/, '')
    .trim()
    .slice(0, 120)
}

/**
 * Napis przycisku do statystyk kliknięć. Pomijamy napisy, które mogą zawierać dane
 * (kwoty, daty, numery dokumentów, e-maile) i zbyt długie – liczymy funkcje, nie treść.
 */
export function normalizeActionLabel(raw: string | null | undefined): string {
  const t = normalizeTabLabel(raw).slice(0, 60)
  if (t.length < 2 || t.length > 40) return ''
  if (/@|\d{3,}|\d+[.,:/-]\d+|zł|грн|₴|UAH|PLN|EUR/i.test(t)) return ''
  if (!/\p{L}/u.test(t)) return ''
  return t
}

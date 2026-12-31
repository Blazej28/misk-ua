/**
 * Dobór zestawu materiałów do rozmiaru płytki. Pozycja cennika bywa wspólna dla płytek 60x60 i 120x120,
 * a ma przypięty jeden zestaw (np. „Płytki 120x60”). Z nazwy pozycji oferty („… 59,8x59,8cm”) wybieramy
 * zestaw „Płytki NxM” o najmniejszym boku, który mieści płytkę.
 */

const DIMS = /(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)/i

/** Dłuższy bok płytki z nazwy, w cm; null gdy w nazwie nie ma wymiaru. */
export function tileMaxSide(name: string | null | undefined): number | null {
  const m = String(name ?? '').match(DIMS)
  if (!m) return null
  const a = Number(m[1].replace(',', '.'))
  const b = Number(m[2].replace(',', '.'))
  if (!(a > 0 && b > 0)) return null
  return Math.max(a, b)
}

/** Czy zestaw jest „płytkowy” z rozmiarem w nazwie, np. „Płytki 60x60 (klej…)”, „Płytki do 30x30”. */
export function isTileKit(name: string | null | undefined): boolean {
  return /^\s*p[łl]ytki\b/i.test(String(name ?? '')) && tileMaxSide(name) != null
}

/**
 * Zestaw płytkowy, który pasuje do pozycji lepiej niż obecny; null, gdy obecny pasuje
 * albo obecny zestaw nie jest płytkowy (np. cokoliki, schody – tam nie podpowiadamy).
 */
export function betterTileKit<K extends { id: string; name: string }>(
  itemName: string,
  currentKitId: string | null | undefined,
  kits: K[],
): K | null {
  const current = currentKitId ? kits.find(k => k.id === currentKitId) : undefined
  if (!current || !isTileKit(current.name)) return null
  const side = tileMaxSide(itemName)
  if (side == null) return null
  const tile = kits.filter(k => isTileKit(k.name)).map(k => ({ k, side: tileMaxSide(k.name)! }))
  if (!tile.length) return null
  const fits = tile.filter(t => t.side >= side * 0.95).sort((a, b) => a.side - b.side)
  const pick = fits[0] ?? tile.sort((a, b) => b.side - a.side)[0]
  if (pick.k.id === current.id) return null
  // ten sam rozmiar w obu (np. dwa zestawy 60x60) – nie zmieniamy wyboru użytkownika
  if (pick.side === tileMaxSide(current.name)) return null
  return pick.k
}

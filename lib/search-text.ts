/**
 * Wyszukiwanie „jak w Excelu”: po dowolnym fragmencie tekstu, bez rozróżniania
 * wielkości liter i bez polskich znaków („chabr” znajdzie „Gdynia - Chabrowa”,
 * „lodz” znajdzie „Łódź”).
 */

/** Tekst do porównań: małe litery, bez znaków diakrytycznych, pojedyncze spacje. */
export function normalizeSearchText(text: string | null | undefined): string {
  if (!text) return ''
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'l')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Czy tekst pasuje do zapytania. Każde słowo zapytania musi wystąpić gdziekolwiek
 * w tekście (w dowolnej kolejności), więc „chabr gdy” też znajdzie „Gdynia - Chabrowa”.
 * Puste zapytanie pasuje do wszystkiego.
 */
export function matchesSearch(text: string | null | undefined | (string | null | undefined)[], query: string): boolean {
  const words = normalizeSearchText(query).split(' ').filter(Boolean)
  if (!words.length) return true
  const hay = normalizeSearchText(Array.isArray(text) ? text.filter(Boolean).join(' ') : text)
  return words.every(w => hay.includes(w))
}

export const plCollator = new Intl.Collator('pl', { sensitivity: 'base', numeric: true })

/** Kopia listy posortowana alfabetycznie po nazwie (polska kolejność: a, ą, b, c, ć…; liczby naturalnie). */
export function sortByName<T>(
  items: T[],
  name: (item: T) => string | null | undefined = item => (item as { name?: string }).name,
): T[] {
  return [...items].sort((a, b) => plCollator.compare((name(a) ?? '').trim(), (name(b) ?? '').trim()))
}

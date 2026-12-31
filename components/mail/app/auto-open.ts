/**
 * Pierwsza (najnowsza) wiadomość z listy otwiera się sama po wejściu do folderu, żeby podgląd nie był pusty.
 * Tylko raz na wejście (po Esc nie wraca), nie przy szukaniu i nie tam, gdzie wiadomość zasłania listę
 * (telefon, podgląd „Wyłączony”). Samo otwarcie nie oznacza maila jako przeczytanego.
 */
export function pickAutoOpen<T>(
  rows: readonly T[],
  s: { done: boolean; searching: boolean; splitView: boolean },
): T | null {
  if (s.done || s.searching || !s.splitView) return null
  return rows[0] ?? null
}

/** Lista i podgląd obok siebie (ten sam próg co klasy `md:` na ekranie Poczty). */
export const isWideMailView = () => window.matchMedia('(min-width: 768px)').matches

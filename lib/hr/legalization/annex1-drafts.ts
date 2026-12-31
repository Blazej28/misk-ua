/** Początek klucza poprawek „Załącznika nr 1” w pamięci przeglądarki (są w nich PESEL i telefon cudzoziemca). */
export const ANNEX1_DRAFT_PREFIX = 'misk-annex1-'

/** Wylogowanie: usuń poprawki wszystkich osób z tej przeglądarki (wspólny komputer). */
export function clearAnnex1Drafts(storage: Storage | undefined = globalThis.localStorage): void {
  try {
    if (!storage) return
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i))
    for (const k of keys) if (k?.startsWith(ANNEX1_DRAFT_PREFIX)) storage.removeItem(k)
  } catch {
    /* prywatne okno */
  }
}

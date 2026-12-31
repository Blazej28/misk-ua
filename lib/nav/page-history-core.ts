/**
 * Historia stron w programie (od wejścia do programu, w tej karcie przeglądarki).
 * Logo MiSK w lewym górnym rogu cofa o jedną stronę – zawsze w programie: gdy cofać nie ma dokąd,
 * prowadzi na stronę główną panelu zamiast wychodzić z programu.
 */
export const PAGE_HISTORY_KEY = 'misk:page-history'
export const PAGE_HISTORY_MAX = 100

/** Nowy stos po wejściu na `url`: powrót na poprzednią stronę zdejmuje bieżącą, inna strona dokłada się na wierzch. */
export function nextHistory(stack: readonly string[], url: string): string[] {
  if (stack[stack.length - 1] === url) return [...stack]
  if (stack.length >= 2 && stack[stack.length - 2] === url) return stack.slice(0, -1)
  const out = [...stack, url]
  return out.length > PAGE_HISTORY_MAX ? out.slice(out.length - PAGE_HISTORY_MAX) : out
}

/** Dokąd cofnąć: 'back' – poprzednia strona programu jest w historii przeglądarki; inaczej adres strony głównej. */
export function backTarget(stack: readonly string[], home: string): 'back' | string {
  return stack.length >= 2 ? 'back' : home
}

export function readHistory(raw: string | null): string[] {
  try {
    const v = JSON.parse(raw ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.startsWith('/')) : []
  } catch {
    return []
  }
}

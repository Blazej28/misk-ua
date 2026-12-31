import { knowledgeWords, type KnowledgeEntry } from './knowledge'

/**
 * Kolejka „MiSKa nie wiedziała” (MISK Brain 360, pkt 15): pytania, na które MiSKa nie znała odpowiedzi
 * (flag_reason unknown / no_data) albo dostała łapkę w dół, jeszcze nierozpatrzone. Podobne pytania łączymy w grupy,
 * żeby administracja odpowiadała raz, a odpowiedź trafiała do wiedzy MiSKi dla wszystkich.
 */
export interface GapItem {
  id: string
  question: string
  company_id: string | null
  created_at: string
  flag_reason?: string | null
  rating?: number | null
  escalated_at?: string | null
}

export interface GapGroup {
  /** Najnowsze pytanie grupy – pokazywane jako tytuł */
  question: string
  ids: string[]
  count: number
  companies: number
  latest: string
  /** Ktoś czeka na odpowiedź (pytanie przekazane administracji) – tym osobom odpowiedź jest wysyłana */
  waiting: number
  waitingIds: string[]
  /** Wpis wiedzy, który już wygląda na odpowiedź (do sprawdzenia, czy MiSKa go nie użyła, czy jest zły) */
  known: { question: string; answer: string } | null
}

/** Pytanie wchodzi do kolejki: nie wiedziała / brak danych / łapka w dół, bez odpowiedzi administracji i nie w archiwum. */
export function isGap(r: {
  flag_reason?: string | null
  rating?: number | null
  admin_replied_at?: string | null
  reviewed_at?: string | null
}): boolean {
  if (r.admin_replied_at || r.reviewed_at) return false
  return r.flag_reason === 'unknown' || r.flag_reason === 'no_data' || r.rating === -1
}

/** Podobieństwo pytań: wspólne początki słów / mniejszy zbiór (krótkie pytanie zawarte w dłuższym też pasuje). */
export function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let common = 0
  for (const w of a) if (b.has(w)) common++
  // Jedno wspólne słowo przy dłuższych pytaniach to za mało („ile faktur…” i „ile VAT…” to różne sprawy)
  if (common < Math.min(2, a.size, b.size)) return 0
  return common / Math.min(a.size, b.size)
}

export const GAP_GROUP_MIN = 0.6
/** Wpis wiedzy uznajemy za „już jest”, gdy pokrywa co najmniej tyle słów pytania (i minimum 2 słowa). */
export const GAP_KNOWN_MIN = 0.6

export function groupGaps(items: GapItem[], knowledge: KnowledgeEntry[] = []): GapGroup[] {
  const sorted = [...items].sort((a, b) => b.created_at.localeCompare(a.created_at))
  const groups: { words: Set<string>; items: GapItem[] }[] = []
  for (const it of sorted) {
    const w = knowledgeWords(it.question)
    const g = w.size ? groups.find(x => similarity(x.words, w) >= GAP_GROUP_MIN) : undefined
    if (g) g.items.push(it)
    else groups.push({ words: w, items: [it] })
  }
  const kw = knowledge.map(e => ({ e, w: knowledgeWords(e.question) }))
  return groups
    .map(g => {
      let known: GapGroup['known'] = null
      let best = 0
      for (const k of kw) {
        let common = 0
        for (const w of g.words) if (k.w.has(w)) common++
        const s = g.words.size ? common / g.words.size : 0
        if (common >= 2 && s >= GAP_KNOWN_MIN && s > best) {
          best = s
          known = { question: k.e.question, answer: k.e.answer }
        }
      }
      return {
        question: g.items[0].question,
        ids: g.items.map(i => i.id),
        count: g.items.length,
        companies: new Set(g.items.map(i => i.company_id ?? '-')).size,
        latest: g.items[0].created_at,
        waiting: g.items.filter(i => i.escalated_at).length,
        waitingIds: g.items.filter(i => i.escalated_at).map(i => i.id),
        known,
      }
    })
    .sort((a, b) => b.waiting - a.waiting || b.count - a.count || b.latest.localeCompare(a.latest))
}

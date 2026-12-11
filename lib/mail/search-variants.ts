import { normalizeSearchText } from '@/lib/search-text'
import { MT } from './texts'

/**
 * Warianty frazy do wyszukiwania na serwerze poczty (IMAP SEARCH i Microsoft Graph nie ignorują ogonków):
 * oryginał, wersja bez ogonków („próba” → „proba”) i – gdy fraza jest bez ogonków – wersje z jedną literą
 * z ogonkiem („pro” → „pró”), wg liter języka wersji (MT.searchAccents, np. „oó aą …”). Bez dubli, najwyżej max.
 */
export function searchVariants(q: string, max = 6, accents: string = MT.searchAccents): string[] {
  const s = q.trim().replace(/\s+/g, ' ').slice(0, 100)
  if (!s) return []
  const out: string[] = []
  const add = (v: string) => {
    if (v && out.length < max && !out.some(x => x.toLowerCase() === v.toLowerCase())) out.push(v)
  }
  add(s)
  const folded = normalizeSearchText(s)
  add(folded)
  if (folded !== s.toLowerCase()) return out
  // litera bez ogonka → jej odpowiedniki z ogonkiem, np. { o: ['ó'], a: ['ą'] }
  const map = new Map<string, string[]>()
  for (const group of accents.split(/\s+/).filter(Boolean)) map.set(group[0], [...group.slice(1)])
  // od końca frazy: przy pisaniu „pro”, „prot”… ogonek najczęściej jest w ostatnich literach
  const lower = s.toLowerCase()
  for (let i = lower.length - 1; i >= 0 && out.length < max; i--) {
    for (const acc of map.get(lower[i]) ?? []) add(lower.slice(0, i) + acc + lower.slice(i + 1))
  }
  return out
}

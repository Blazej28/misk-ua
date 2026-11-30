/**
 * Odpowiedź MiSKI → kawałki do wyświetlenia: zwykły tekst, **pogrubienie** i linki
 * ([tekst](https://…) oraz gołe adresy https://…). Linki do naszej aplikacji zamieniamy na ścieżkę,
 * żeby otwierały się w tej samej karcie bez przeładowania. Inne schematy niż http(s) i „/” zostają tekstem.
 */
export type RichPart = { kind: 'text'; text: string } | { kind: 'bold'; text: string } | { kind: 'link'; text: string; href: string; internal: boolean }

const APP_HOSTS = ['mojasuperksiegowa.pl', 'www.mojasuperksiegowa.pl']
const TOKEN = /(\*\*[^*\n]+\*\*)|\[([^\]\n]+)\]\(((?:https?:\/\/|\/)[^\s)]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?"'”»])/g

export function miskaLink(raw: string): { href: string; internal: boolean } | null {
  if (raw.startsWith('/') && !raw.startsWith('//')) return { href: raw, internal: true }
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    if (APP_HOSTS.includes(u.hostname)) return { href: `${u.pathname}${u.search}${u.hash}`, internal: true }
    return { href: u.toString(), internal: false }
  } catch {
    return null
  }
}

export function parseMiskaLine(line: string): RichPart[] {
  const out: RichPart[] = []
  let last = 0
  for (const m of line.matchAll(TOKEN)) {
    const at = m.index ?? 0
    if (at > last) out.push({ kind: 'text', text: line.slice(last, at) })
    last = at + m[0].length
    if (m[1]) {
      out.push({ kind: 'bold', text: m[1].slice(2, -2) })
      continue
    }
    const raw = m[3] ?? m[4]
    const link = miskaLink(raw)
    if (link) out.push({ kind: 'link', text: m[2] ?? raw, ...link })
    else out.push({ kind: 'text', text: m[0] })
  }
  if (last < line.length) out.push({ kind: 'text', text: line.slice(last) })
  return out
}

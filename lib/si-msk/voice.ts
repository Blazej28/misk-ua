/**
 * Głos w czacie MiSKI: tekst odpowiedzi do odczytania na głos (bez gwiazdek i adresów)
 * oraz podział na krótkie kawałki (przeglądarki ucinają długie wypowiedzi).
 */

/** Odpowiedź MiSKI → zwykły tekst do syntezy mowy: **pogrubienie** bez gwiazdek, [tekst](link) → tekst, gołe adresy → „link”. */
export function speakableText(md: string): string {
  return md
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/https?:\/\/[^\s<>()]+[^\s<>().,;:!?"'”»]/g, 'link')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/[*_`#>]+/g, ' ')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
}

/** Dzieli tekst na kawałki do ~maxLen znaków, po zdaniach i liniach (Chrome przerywa długie wypowiedzi). */
export function speechChunks(text: string, maxLen = 220): string[] {
  const sentences = text
    .split(/(?<=[.!?…:;])\s+|\n+/)
    .map(s => s.trim())
    .filter(Boolean)
  const out: string[] = []
  let cur = ''
  for (const s of sentences) {
    if (s.length > maxLen) {
      if (cur) out.push(cur)
      cur = ''
      for (const part of s.split(/(?<=,)\s+/)) {
        if (cur && cur.length + part.length + 1 > maxLen) {
          out.push(cur)
          cur = part
        } else cur = cur ? `${cur} ${part}` : part
      }
      continue
    }
    if (cur && cur.length + s.length + 1 > maxLen) {
      out.push(cur)
      cur = s
    } else cur = cur ? `${cur} ${s}` : s
  }
  if (cur) out.push(cur)
  return out
}

/** Doklejenie podyktowanego tekstu do tego, co już jest w polu pytania. */
export function joinDictation(base: string, spoken: string): string {
  const b = base.trimEnd()
  const s = spoken.trim()
  if (!b) return s
  if (!s) return b
  return `${b} ${s}`
}

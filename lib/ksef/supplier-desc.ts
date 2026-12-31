import { parseFaXml } from './fa-xml'

/**
 * „Opis dostawcy” na liście zakupów: krótko, co dostawca sprzedał.
 * Kolejność: opis wpisany na fakturze (notatka, np. z odczytu AI, jak w KUPCY) →
 * pierwsza linia opisu AI → nazwy pozycji z XML KSeF (do 3).
 */
export function supplierDescription(inv: {
  notes?: string | null
  ai_description?: string | null
  xml_content?: string | null
}): string | null {
  const clip = (s: string) => (s.length > 160 ? `${s.slice(0, 157).trimEnd()}…` : s)
  const note = inv.notes?.trim()
  // Notatki techniczne z importu arkusza („Z arkusza … Kupił: …; Płatność: …”) nie opisują zakupu
  if (note && !/^z arkusza\b/i.test(note)) return clip(note.split('\n')[0].trim())
  const ai = inv.ai_description?.split('\n')[0]?.trim()
  if (ai) return clip(ai)
  if (!inv.xml_content) return null
  try {
    const names: string[] = []
    for (const l of parseFaXml(inv.xml_content).lines) {
      if (l.before) continue
      const n = l.name?.replace(/\s+/g, ' ').trim()
      if (n && !names.some(x => x.toLowerCase() === n.toLowerCase())) names.push(n)
    }
    if (!names.length) return null
    const shown = names.slice(0, 3).map(n => (n.length > 60 ? `${n.slice(0, 57).trimEnd()}…` : n))
    return clip(shown.join(', ') + (names.length > 3 ? ` i ${names.length - 3} inne` : ''))
  } catch {
    return null
  }
}

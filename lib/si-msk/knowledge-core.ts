/** Walidacja wpisu wiedzy MiSKi (bez zależności od bazy – do testów). */
export function cleanKnowledge(
  body: unknown,
):
  { question: string; answer: string; company_id: string | null; source_answer_id: string | null } | { error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const question = typeof b.question === 'string' ? b.question.trim() : ''
  const answer = typeof b.answer === 'string' ? b.answer.trim() : ''
  if (question.length < 2) return { error: 'Wpisz pytanie' }
  if (question.length > 1000) return { error: 'Pytanie może mieć najwyżej 1000 znaków' }
  if (answer.length < 2) return { error: 'Wpisz odpowiedź' }
  if (answer.length > 4000) return { error: 'Odpowiedź może mieć najwyżej 4000 znaków' }
  const company = typeof b.company_id === 'string' && /^[\w-]{1,100}$/.test(b.company_id) ? b.company_id : null
  const source =
    typeof b.source_answer_id === 'string' && /^[0-9a-f-]{36}$/.test(b.source_answer_id) ? b.source_answer_id : null
  return { question, answer, company_id: company, source_answer_id: source }
}

/**
 * Okres obowiązywania i źródło wpisu wiedzy (migracja 425, MISK Brain 360 pkt 5). Tylko pola, które przyszły
 * w żądaniu; pusty tekst = wyczyszczenie pola. Daty RRRR-MM-DD, „do” nie wcześniej niż „od”.
 */
export function cleanValidity(
  body: unknown,
): { valid_from?: string | null; valid_to?: string | null; source?: string | null } | { error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const out: { valid_from?: string | null; valid_to?: string | null; source?: string | null } = {}
  for (const k of ['valid_from', 'valid_to'] as const) {
    if (!(k in b)) continue
    const v = typeof b[k] === 'string' ? (b[k] as string).trim() : ''
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: 'Data w formacie RRRR-MM-DD' }
    if (v && Number.isNaN(Date.parse(`${v}T00:00:00Z`))) return { error: 'Nieprawidłowa data' }
    out[k] = v || null
  }
  if ('source' in b) {
    const v = typeof b.source === 'string' ? b.source.trim() : ''
    if (v.length > 500) return { error: 'Źródło może mieć najwyżej 500 znaków' }
    out.source = v || null
  }
  if (out.valid_from && out.valid_to && out.valid_to < out.valid_from)
    return { error: 'Data „Ważne do” jest wcześniejsza niż „Ważne od”' }
  return out
}

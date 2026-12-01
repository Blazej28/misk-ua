/** Walidacja wpisu wiedzy MiSKI (bez zależności od bazy – do testów). */
export function cleanKnowledge(
  body: unknown,
): { question: string; answer: string; company_id: string | null; source_answer_id: string | null } | { error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const question = typeof b.question === 'string' ? b.question.trim() : ''
  const answer = typeof b.answer === 'string' ? b.answer.trim() : ''
  if (question.length < 2) return { error: 'Wpisz pytanie' }
  if (question.length > 1000) return { error: 'Pytanie może mieć najwyżej 1000 znaków' }
  if (answer.length < 2) return { error: 'Wpisz odpowiedź' }
  if (answer.length > 4000) return { error: 'Odpowiedź może mieć najwyżej 4000 znaków' }
  const company = typeof b.company_id === 'string' && /^[\w-]{1,100}$/.test(b.company_id) ? b.company_id : null
  const source = typeof b.source_answer_id === 'string' && /^[0-9a-f-]{36}$/.test(b.source_answer_id) ? b.source_answer_id : null
  return { question, answer, company_id: company, source_answer_id: source }
}

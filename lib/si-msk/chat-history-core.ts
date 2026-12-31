/**
 * Historia rozmowy z MiSKą w aplikacji (tabela miska_chat_history, migracja 131).
 * Trzymana 24 godziny dla osoby i firmy: po zamknięciu okna, przeładowaniu czy przejściu na inny ekran
 * rozmowa wraca, a MiSKa dostaje ją jako kontekst. Starsze wiadomości wygasają.
 */

export const HISTORY_TTL_MS = 24 * 60 * 60 * 1000
export const HISTORY_MAX_MESSAGES = 60
const MAX_CONTENT_CHARS = 20000

export interface StoredChatMessage {
  role: 'user' | 'assistant'
  content: string
  /** Czas wiadomości (ISO) – po 24 h wiadomość wygasa */
  at: string
  answerId?: string | null
  offerId?: string
}

const ID_RE = /^[\w-]{1,80}$/

/**
 * Czyści listę z przeglądarki albo z bazy: tylko poprawne wiadomości z ostatnich 24 h, bez błędów,
 * najwyżej HISTORY_MAX_MESSAGES najnowszych. Brak czasu albo czas z przyszłości = teraz.
 */
export function cleanHistory(raw: unknown, now = Date.now()): StoredChatMessage[] {
  if (!Array.isArray(raw)) return []
  const out: StoredChatMessage[] = []
  for (const m of raw) {
    if (!m || typeof m !== 'object') continue
    const r = m as Record<string, unknown>
    if (r.role !== 'user' && r.role !== 'assistant') continue
    if (r.error) continue
    if (typeof r.content !== 'string' || !r.content.trim()) continue
    const t = typeof r.at === 'string' ? Date.parse(r.at) : NaN
    const at = Number.isFinite(t) && t <= now ? t : now
    if (now - at > HISTORY_TTL_MS) continue
    const msg: StoredChatMessage = {
      role: r.role,
      content: r.content.slice(0, MAX_CONTENT_CHARS),
      at: new Date(at).toISOString(),
    }
    if (typeof r.answerId === 'string' && ID_RE.test(r.answerId)) msg.answerId = r.answerId
    if (typeof r.offerId === 'string' && ID_RE.test(r.offerId)) msg.offerId = r.offerId
    out.push(msg)
  }
  return out.slice(-HISTORY_MAX_MESSAGES)
}

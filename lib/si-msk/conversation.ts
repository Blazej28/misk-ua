export type ChatTurn = { role: 'user' | 'assistant'; content: string }

/**
 * Historia + pytanie jako wiadomości dla modelu: role muszą się przeplatać i zaczynać od użytkownika,
 * więc sąsiednie wiadomości tej samej osoby łączymy, a odpowiedzi sprzed pierwszego pytania pomijamy.
 */
export function conversationMessages(history: ChatTurn[], question: string): ChatTurn[] {
  const out: ChatTurn[] = []
  for (const t of [...history, { role: 'user' as const, content: question }]) {
    const content = t.content.trim()
    if (!content) continue
    if (!out.length && t.role === 'assistant') continue
    const last = out[out.length - 1]
    if (last && last.role === t.role) last.content = `${last.content}\n${content}`
    else out.push({ role: t.role, content })
  }
  return out
}


/** Wiersz historii WhatsApp potrzebny do zbudowania rozmowy. */
export interface WaHistoryRow {
  direction: string
  body: string | null
  media_content_type?: string | null
  num_media?: number | null
}

const MAX_TURN_CHARS = 600

/**
 * Ostatnie wiadomości z WhatsApp (od najnowszej, jak z bazy) jako historia rozmowy dla MiSKI.
 * Plik od użytkownika opisujemy w nawiasie, żeby MiSKA wiedziała, że coś zostało wysłane i zapisane.
 * Pomijamy komunikaty „Sprawdzam dane…”, które nic nie wnoszą.
 */
export function whatsappHistory(rowsNewestFirst: WaHistoryRow[], maxTurns = 10): ChatTurn[] {
  const turns: ChatTurn[] = []
  for (const r of rowsNewestFirst.slice(0, maxTurns).reverse()) {
    let text = (r.body ?? '').trim()
    if (r.direction === 'incoming' && (r.media_content_type || (r.num_media ?? 0) > 0)) {
      const kind = r.media_content_type === 'application/pdf' ? 'plik PDF' : 'zdjęcie'
      text = `[Użytkownik wysłał ${kind}${text ? ` z podpisem „${text}”` : ''}; plik jest zapisany w historii WhatsApp w aplikacji]`
    }
    if (!text) continue
    if (r.direction === 'outgoing' && /^Sprawdzam dane firmy .*odpowiem za chwile\.?$/.test(text)) continue
    turns.push({ role: r.direction === 'incoming' ? 'user' : 'assistant', content: text.slice(0, MAX_TURN_CHARS) })
  }
  return turns
}

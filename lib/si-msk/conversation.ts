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
  raw_payload?: unknown
}

/** Nazwy akcji systemu w historii (klucz z routera WhatsApp). */
const ACTION_LABELS: Record<string, string> = {
  forward_file: 'przekazanie pliku',
  message: 'wiadomość do księgowej',
  document: 'zapis dokumentu',
  protocol: 'protokół',
  protocol_reply: 'protokół',
  offer: 'oferta',
  fuel: 'tankowanie',
  help: 'pomoc',
  admin_reply: 'odpowiedź administracji',
}

/** Czy wiadomość wychodząca to wynik akcji systemu (zapisany znacznik albo typowy początek starszych komunikatów akcji). */
function systemAction(r: WaHistoryRow): string | null {
  const p = r.raw_payload as { source?: string; action?: string } | null | undefined
  if (p && typeof p === 'object' && p.source === 'action') return p.action || 'akcja'
  if (/^(✅|📁|📄|📎|🧾|⛽)/u.test((r.body ?? '').trim())) return 'akcja'
  return null
}

const MAX_TURN_CHARS = 600

/**
 * Ostatnie wiadomości z WhatsApp (od najnowszej, jak z bazy) jako historia rozmowy dla MiSKI.
 * Plik od użytkownika opisujemy w nawiasie, żeby MiSKA wiedziała, że coś zostało wysłane i zapisane.
 * Pomijamy komunikaty „Sprawdzam dane…”, które nic nie wnoszą.
 * Wyniki akcji systemu (przekazanie pliku, zapis w Kadrach…) oznaczamy, żeby model ich nie odwoływał.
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
    const action = r.direction === 'outgoing' ? systemAction(r) : null
    if (action) {
      const label = ACTION_LABELS[action] ?? 'akcja'
      text = `[Akcja systemu MiSKA (${label}) – to zostało naprawdę wykonane automatycznie, a wiadomość poniżej jest jej wynikiem]\n${text}`
    }
    turns.push({ role: r.direction === 'incoming' ? 'user' : 'assistant', content: text.slice(0, MAX_TURN_CHARS) })
  }
  return turns
}

/**
 * Co w WhatsApp robi system MiSKA poza odpowiedziami AI. Model tych akcji nie wykonuje, ale musi o nich wiedzieć,
 * żeby nie „prostował” wiadomości, które naprawdę wysłał system (przekazany plik, zapis w Kadrach…).
 */
export const WHATSAPP_ACTIONS_NOTE =
  '\n\nW WhatsApp MiSKA to nie tylko Ty: oprócz Twoich odpowiedzi automatyczne akcje systemu naprawdę wykonują operacje – ' +
  'przekazują plik wskazanej osobie z firmy (np. „wyślij ten plik do Jana Kowalskiego”, także z dopiskiem), zapisują kopię w Kadrach w dokumentach pracownika, ' +
  'zapisują zdjęcia i PDF-y faktur, paragonów, polis i innych dokumentów w firmie, zapisują protokoły, oferty i tankowania, przekazują wiadomości „do księgowej” ' +
  'i przygotowują szkice faktur do zatwierdzenia (TAK / NIE). Gdy użytkownik pyta, czy coś takiego zrobić, powiedz, że wystarczy o to poprosić w WhatsApp (np. wysłać plik z poleceniem).'

export const SYSTEM_ACTIONS_NOTE =
  ' Wiadomość oznaczona „[Akcja systemu MiSKA …]” została naprawdę wykonana przez system – nie zaprzeczaj jej, nie pisz, że to nieprawda albo że nie ma takiej możliwości, i jej nie odwołuj. ' +
  'Nie poprawiaj ani nie odwołuj też swoich wcześniejszych odpowiedzi z własnej inicjatywy; zrób to tylko wtedy, gdy wynik narzędzia albo dane firmy wprost im przeczą, i podaj, które dane. ' +
  'Odpowiadaj na bieżące pytanie, nie komentuj wcześniejszych wiadomości, jeśli użytkownik o nie nie pyta.'

/**
 * „Napisz z MiSKą” w oknie „Nowa wiadomość” (Poczta): polecenia dla AI i sprzątanie odpowiedzi.
 * Endpoint: app/api/poczta/ai-draft. Testy: tests/mail-compose-core.test.ts.
 */

export const AI_DRAFT_MODES = ['write', 'improve', 'shorter', 'formal', 'friendly', 'english'] as const
export type AiDraftMode = (typeof AI_DRAFT_MODES)[number]

const TASK: Record<AiDraftMode, string> = {
  write: 'Napisz treść e-maila według polecenia.',
  improve: 'Popraw tekst: ortografia, interpunkcja, styl i jasność. Zachowaj sens, ton i długość.',
  shorter: 'Skróć tekst o mniej więcej połowę, zostaw najważniejsze informacje i prośby.',
  formal:
    'Przepisz tekst bardziej oficjalnie i uprzejmie (forma grzecznościowa „Pan”, „Pani” albo „Państwo” dobrana do odbiorcy, biznesowy ton).',
  friendly: 'Przepisz tekst cieplej i bardziej bezpośrednio, ale nadal profesjonalnie.',
  english: 'Przetłumacz tekst na naturalny, biznesowy angielski.',
}

export function aiDraftSystem(userName: string): string {
  return [
    'Jesteś MiSKą – asystentką w programie księgowym MiSK. Pomagasz napisać e-mail, który wyśle użytkownik.',
    userName ? `Autor maila: ${userName}.` : '',
    'Zasady:',
    '- piszesz po ukraińsku (chyba że polecenie mówi inaczej), prosto i konkretnie, bez lania wody,',
    '- zwracasz TYLKO treść maila: bez tematu, bez komentarzy, bez cudzysłowów wokół całości,',
    '- bez stopki i podpisu (program dokleja stopkę sam), bez „[Twoje imię]” i innych pól do uzupełnienia,',
    '- nie wymyślaj kwot, dat, numerów faktur ani faktów, których nie ma w poleceniu lub w treści,',
    '- gdy w poleceniu brakuje szczegółu, napisz zdanie ogólne zamiast zgadywać,',
    '- przy nowym mailu zacznij od powitania („Dzień dobry,”), zakończ krótko („Pozdrawiam”).',
    '- zwrot do odbiorcy dobierz z kontekstu: imię i nazwisko z podpisu lub nagłówka wiadomości, na którą odpowiadasz (zwłaszcza ostatniej), albo z adresu e-mail; mężczyzna → „Pan”, kobieta → „Pani” (np. „Czy mógłby Pan…”, „Dziękuję Pani…”),',
    '- „Państwo” tylko gdy piszesz do firmy, działu albo kilku osób; gdy z kontekstu nie da się ustalić płci, pisz bezosobowo („Proszę o przesłanie…”) – nigdy „Pan lub Pani” ani „Pan/Pani”,',
    '- gdy w korespondencji ludzie mówią sobie po imieniu, możesz pisać na „Ty”,',
    'Gdy piszesz nowy mail bez tematu, w pierwszej linii podaj „Temat: …”, a treść od następnej linii.',
  ]
    .filter(Boolean)
    .join('\n')
}

export function aiDraftPrompt(p: {
  mode: AiDraftMode
  instruction: string
  subject: string
  text: string
  quote: string
  to: string
}): string {
  return [
    `Zadanie: ${TASK[p.mode]}`,
    p.instruction ? `Polecenie użytkownika: ${p.instruction}` : '',
    p.to ? `Odbiorca: ${p.to}` : '',
    p.subject ? `Temat: ${p.subject}` : 'Temat: (brak – zaproponuj)',
    p.text.trim()
      ? `Obecna treść (${p.mode === 'write' ? 'szkic, wykorzystaj go' : 'do przerobienia'}):\n${p.text}`
      : '',
    p.quote.trim() ? `Wiadomość, na którą odpowiadamy (tylko do kontekstu, nie powtarzaj jej):\n${p.quote}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** Odpowiedź modelu → { subject?, text } (temat z pierwszej linii „Temat: …”, bez cudzysłowów i bloków kodu). */
export function cleanAiDraft(raw: string): { subject?: string; text: string } {
  let t = raw
    .trim()
    .replace(/^```[a-z]*\n?|\n?```$/g, '')
    .trim()
  let subject: string | undefined
  const m = t.match(/^(?:\*\*)?Temat:(?:\*\*)?\s*(.+)\n+/i)
  if (m) {
    subject = m[1].trim().replace(/^["„]|["”]$/g, '')
    t = t.slice(m[0].length).trim()
  }
  t = t.replace(/^["„]([\s\S]*)["”]$/, '$1').trim()
  return subject ? { subject, text: t } : { text: t }
}

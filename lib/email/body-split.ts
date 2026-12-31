/**
 * Podgląd maila: dzieli treść na nową wiadomość i resztę (cytowane wcześniejsze maile, stopka z adresem/telefonem/NIP).
 * Domyślnie pokazujemy tylko nową wiadomość, resztę pod „Pokaż całość”.
 */

/** Usuwa śmieci z konwersji HTML → tekst: „<tel:…>”, „<mailto:…>”, „<https://…>” obok tekstu i znaczniki obrazków. */
export function cleanEmailText(t: string): string {
  return t
    .replace(/<(?:tel|mailto|https?):[^>\s]*>/gi, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const QUOTE_START = [
  /^-{2,}\s*(original message|oryginalna wiadomość|wiadomość oryginalna|forwarded message|przekazana wiadomość)/i,
  /^_{5,}\s*$/,
  /^(w dniu|dnia) .{3,200}(napisał|napisała|pisze)/i,
  /^on .{3,200} wrote:?\s*$/i,
  /^>/,
]
/** „Od: …” i zaraz potem „Data:/Wysłano:/Do:/Sent:/To:” – nagłówek cytowanego maila. */
const HEADER_FROM = /^(od|from)\s*:/i
const HEADER_NEXT = /^(data|wysłano|do|temat|sent|date|to|subject)\s*:/i

const SIG_START = [
  /^--\s*$/,
  /^\[(obraz|image|logo)[^\]]*\]\s*$/i,
  /^(pozdrawiam|z poważaniem|serdecznie pozdrawiam|pozdrowienia|best regards|regards|kind regards)\b/i,
]
const CONTACT = /^(tel|tel\.|telefon|mob|kom|gsm|fax|nip|krs|regon|ul\.|e-?mail|www\.|\+?\d[\d\s-]{7,}$)/i

export function splitEmailBody(raw: string): { main: string; rest: string } {
  const text = cleanEmailText(raw)
  const lines = text.split('\n')
  let cut = lines.length

  // 1. Początek cytowanej wcześniejszej wiadomości
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim()
    if (
      QUOTE_START.some(r => r.test(l)) ||
      (HEADER_FROM.test(l) && lines.slice(i + 1, i + 4).some(n => HEADER_NEXT.test(n.trim())))
    ) {
      cut = i
      break
    }
  }
  // 2. Stopka w nowej wiadomości: „--”, logo „[Obraz]”, „Pozdrawiam” (zostaje w treści) albo blok telefon/NIP/KRS
  let sig = cut
  for (let i = 0; i < cut; i++) {
    const l = lines[i].trim()
    if (SIG_START[0].test(l) || SIG_START[1].test(l)) {
      sig = i
      break
    }
    if (SIG_START[2].test(l)) {
      sig = i + 1
      break
    }
    if (CONTACT.test(l) && lines.slice(i, Math.min(cut, i + 6)).filter(n => CONTACT.test(n.trim())).length >= 2) {
      // linia z imieniem i nazwiskiem tuż nad danymi kontaktowymi też jest stopką
      sig = i > 0 && lines[i - 1].trim() && lines[i - 1].trim().length <= 60 ? i - 1 : i
      break
    }
  }
  const main = lines.slice(0, sig).join('\n').trim()
  const rest = lines.slice(sig).join('\n').trim()
  // Gdyby po odcięciu nic nie zostało (np. sam przekazany mail), pokaż całość
  if (!main) return { main: text, rest: '' }
  return { main, rest }
}

/**
 * Powitania, krótkie podziękowania i potwierdzenia („hej”, „dzięki”, „ok”, „👍”; WhatsApp i okno czatu) bez pytania do modelu
 * (przegląd architektury F-04: każda taka wiadomość kosztowała pełne pytanie do MiSKi).
 *
 * Nie dotyczy odpowiedzi na pytanie MiSKi: gdy ostatnia wiadomość MiSKi kończy się znakiem „?”,
 * „ok” może znaczyć „tak, zrób to” – wtedy wiadomość idzie do MiSKi jak dawniej.
 * „TAK” / „NIE” nie są tu rozpoznawane (potwierdzają szkice i inne akcje).
 */
import type { ChatTurn } from '@/lib/si-msk/conversation'

const THANKS = new Set([
  'дякую',
  'щиро дякую',
  'дуже дякую',
  'красно дякую',
  'дякую дуже',
  'спасибі',
  'спасибо',
  'дякс',
  'добре дякую',
  'ок дякую',
  'dzieki',
  'dziekuje',
  'dziekuje bardzo',
  'dzieki wielkie',
  'wielkie dzieki',
  'dziekuje serdecznie',
  'dzienki',
  'thx',
  'thanks',
  'thank you',
  'super dzieki',
  'ok dzieki',
  'okej dzieki',
  'dobra dzieki',
])
const ACKS = new Set([
  'добре',
  'гаразд',
  'ок',
  'океи',
  'окей',
  'зрозуміло',
  'зрозуміла',
  'зрозумів',
  'ясно',
  'супер',
  'чудово',
  'клас',
  'хорошо',
  'понял',
  'ok',
  'okej',
  'okey',
  'oki',
  'okay',
  'k',
  'spoko',
  'super',
  'dobra',
  'dobrze',
  'jasne',
  'rozumiem',
  'git',
  'w porzadku',
  'przyjalem',
  'przyjelam',
  'kumam',
  'ok super',
  'super ok',
])
/**
 * Powitania i „jesteś?”; wiadomość może mieć ich kilka naraz („Pani jesteś? Halo? Słucham. Dzień dobry.”).
 * 22.12.2026: w aplikacji i na WhatsAppie „Hej” kosztowało pełne pytanie.
 */
const HELLO =
  /(?<![\p{L}\d])(привіт|вітаю|добрий день|добрии день|доброго дня|добрий вечір|добрии вечір|добрий вечір|доброго ранку|алло|агов|ти тут|ви тут|привет|здравствуите|здравствуйте|добрый день|hejka|hej|czesc|siema|halo|witam|witaj|dzien dobry|dobry wieczor|jestes( tam)?|spisz|slucham)(?![\p{L}\d])/gu
const isHello = (n: string) => {
  const rest = n.replace(HELLO, '')
  return rest !== n && !rest.replace(/\b(pani|panie|pan)\b/g, '').trim()
}
const EMOJI_ONLY = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}‍️\s]+$/u

function norm(body: string): string {
  return body
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[.!,;:)(\s]+/g, ' ')
    .replace(/ (miska|misko)(?=$| )/g, '')
    .trim()
}

/** Odpowiedź bez modelu albo null (wiadomość idzie do MiSKi). */
export function smallTalkReply(body: string, history: readonly ChatTurn[] = []): string | null {
  const raw = body.trim()
  if (!raw || raw.length > 60) return null
  // Powitanie nie jest odpowiedzią na pytanie MiSKi, więc sprawdzane przed regułą „?”
  const hello = norm(raw).replace(/\?/g, ' ').replace(/\s+/g, ' ').trim()
  if (isHello(hello))
    return /jestes|spisz|ти тут|ви тут/.test(hello)
      ? 'Так, я тут. Чим можу допомогти?'
      : 'Добрий день! Чим можу допомогти?'
  if (raw.length > 40) return null
  const lastMiska = [...history].reverse().find(t => t.role === 'assistant')
  if (lastMiska && /\?\s*$/.test(lastMiska.content.trim())) return null
  if (EMOJI_ONLY.test(raw)) return '🙂'
  const n = norm(raw)
  if (THANKS.has(n)) return 'Будь ласка. Якщо щось знадобиться, просто напишіть.'
  if (ACKS.has(n)) return '👍'
  // „Dobrze, dobrze. Okej. Dobra.” – kilka potwierdzeń naraz
  if (n && n.split(' ').every(w => ACKS.has(w))) return '👍'
  return null
}

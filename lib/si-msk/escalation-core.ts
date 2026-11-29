/**
 * Pytania, na które MiSKA nie znała odpowiedzi, idą do administracji (panel superadmina).
 * Bez zależności serwerowych (testowalne).
 */
import { ACCOUNTANT_HINT } from '@/lib/si-msk/scope'

export type AnswerFlag = 'no_data' | 'unknown' | 'error' | null

/** Czy pytanie przekazujemy administracji (MiSKA nie wiedziała albo nie pobrała danych; błąd techniczny osobno). */
export function shouldEscalate(flag: AnswerFlag): boolean {
  return flag === 'unknown' || flag === 'no_data'
}

export function adminHint(channel: 'app' | 'whatsapp'): string {
  return channel === 'whatsapp'
    ? 'Przekazałam to pytanie administracji – odpowiedź przyjdzie tutaj na WhatsAppie. Dziękujemy za zgłoszone uwagi.'
    : 'Przekazałam to pytanie administracji – odpowiedź przyjdzie w powiadomieniach (dzwonek) i e-mailem. Dziękujemy za zgłoszone uwagi.'
}

/** Zamiast „Proszę sprawdzić to z księgową.” na końcu – informacja, że odpowie administracja. */
export function withAdminHint(text: string, channel: 'app' | 'whatsapp'): string {
  let t = text.trim()
  if (t.endsWith(ACCOUNTANT_HINT)) t = t.slice(0, -ACCOUNTANT_HINT.length).trim()
  return `${t}\n\n${adminHint(channel)}`.trim()
}

/** Treść odpowiedzi administracji dla użytkownika (powiadomienie, e-mail, WhatsApp). */
export function adminReplyText(question: string, reply: string): string {
  const q = question.trim().replace(/\s+/g, ' ')
  return `Odpowiedź administracji na Twoje pytanie do MiSKI:\n„${q.length > 300 ? `${q.slice(0, 300)}…` : q}”\n\n${reply.trim()}`
}

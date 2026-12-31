import { brandedEmailHtml } from '@/lib/email/brand-layout'
import { parseRecipientList } from '@/lib/mail/parse'
import { fromHeader } from '@/lib/email/inbound-core'

/**
 * „Nowa wiadomość” w Poczcie firmy MiSK: nowy mail (nie odpowiedź) z adresu kontakt@ firmy MiSK,
 * np. zaproszenie biura do testowania. Wysyłka przez Resend (domena mojasuperksiegowa.pl jest tam zweryfikowana),
 * odpowiedzi wracają na kontakt@, który jest przekierowany do skrzynki firmy MiSK.
 */
export const MISK_CONTACT_ADDRESS = 'kontakt@mojasuperksiegowa.pl'
export const MISK_CONTACT_NAME = 'MiSK – Moja Interaktywna Super Księgowa'
export const MISK_SEND_MAX_TO = 10
export const MISK_SEND_MAX_TEXT = 10_000

export type MiskSendInput = { to?: unknown; subject?: unknown; text?: unknown }

/** Sprawdza pola i buduje wiadomość do sendEmail (albo zwraca komunikat błędu dla osoby). */
export function buildMiskContactEmail(
  input: MiskSendInput,
):
  | { error: string }
  | { message: { from: string; to: string[]; replyTo: string; subject: string; text: string; html: string } } {
  const { list, bad } = parseRecipientList(typeof input.to === 'string' ? input.to : '')
  if (bad) return { error: `Niepoprawny adres: ${bad}` }
  const to = [...new Set(list.map(a => a.address.toLowerCase()))]
  if (!to.length) return { error: 'Wpisz adres odbiorcy.' }
  if (to.length > MISK_SEND_MAX_TO) return { error: `Najwyżej ${MISK_SEND_MAX_TO} odbiorców w jednej wiadomości.` }
  const subject = String(input.subject ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
  if (subject.length < 2) return { error: 'Wpisz temat.' }
  if (subject.length > 200) return { error: 'Temat może mieć najwyżej 200 znaków.' }
  const text = String(input.text ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
  if (text.length < 2) return { error: 'Wpisz treść wiadomości.' }
  if (text.length > MISK_SEND_MAX_TEXT) return { error: `Treść może mieć najwyżej ${MISK_SEND_MAX_TEXT} znaków.` }
  return {
    message: {
      from: fromHeader(MISK_CONTACT_NAME, MISK_CONTACT_ADDRESS),
      to,
      replyTo: MISK_CONTACT_ADDRESS,
      subject,
      // Wersja tekstowa bez gwiazdek od pogrubień (**tekst**)
      text: text.replace(/\*\*([^*\n]+?)\*\*/g, '$1'),
      html: miskContactHtml(subject, text),
    },
  }
}

/** Wygląd jak e-maile z kodem (logo MiSK, kolory marki i stopka, bez hasła reklamowego); pierwszy link w treści dostaje przycisk. */
export function miskContactHtml(subject: string, text: string): string {
  const url = text.match(/https?:\/\/[^\s<>"]+[^\s<>".,;:!?)]/)?.[0]
  let host = ''
  try {
    host = url ? new URL(url).host.replace(/^www\./, '') : ''
  } catch {
    host = ''
  }
  return brandedEmailHtml({
    preheader: text.replace(/\*\*/g, '').replace(/\s+/g, ' ').slice(0, 140),
    title: '',
    intro: [],
    bodyText: text,
    button: url && host ? { label: `Otwórz ${host}`, url } : undefined,
    footerLines: [MISK_CONTACT_NAME],
  })
}

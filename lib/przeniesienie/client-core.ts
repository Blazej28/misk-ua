/**
 * Panel Bomba: nowy klient zakładany przez biuro (bez bazy – testy).
 * NIP z dokumentów klienta, numer telefonu do WhatsAppa i treści zaproszenia właściciela.
 */

import { isValidUaCompanyCode } from '@/lib/country/ua/ids'

/**
 * Kody firm (ЄДРПОУ 8 cyfr, РНОКПП 10 cyfr) w tekście dokumentu – od najczęstszego.
 * Pomija kody podane w `exclude` (np. kod biura, które wgrywa plik).
 */
export function extractNips(text: string, exclude: string[] = []): string[] {
  const skip = new Set(exclude.map(n => n.replace(/\D/g, '')))
  const counts = new Map<string, number>()
  for (const m of text.matchAll(/(?<!\d)(\d{10}|\d{8})(?!\d)/g)) {
    const code = m[1]
    if (!isValidUaCompanyCode(code) || /^0+$/.test(code) || skip.has(code)) continue
    // Kod podpisany w dokumencie („ЄДРПОУ”, „РНОКПП”, znacznik <TIN>) waży więcej niż przypadkowy ciąg cyfr
    const before = text.slice(Math.max(0, m.index! - 40), m.index!)
    const weight = /ЄДРПОУ|РНОКПП|ІПН|ідентифікаційн|код|TIN/i.test(before) ? 3 : 1
    counts.set(code, (counts.get(code) ?? 0) + weight)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n)
}

/** Numer komórki do zaproszenia (WhatsApp): same cyfry z kierunkowym 380; null = nieprawidłowy. */
export function smsDigits(phone: string | null | undefined): string | null {
  const d = (phone ?? '')
    .replace(/[^\d+]/g, '')
    .replace(/^\+/, '')
    .replace(/^00/, '')
  if (/^\d{9}$/.test(d)) return `380${d}`
  if (/^0\d{9}$/.test(d)) return `38${d}`
  if (/^\d{10,15}$/.test(d) && !d.startsWith('0')) return d
  return null
}

export const EMAIL_OK = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)

/** Zaproszenie na WhatsApp (z polskimi znakami – WhatsApp nie liczy znaków jak SMS). */
export function invitePhoneText(o: { person: string; company: string; link: string }): string {
  return (
    `Доброго дня! Бухгалтерське бюро (${o.person}) веде тепер облік компанії ${o.company} у програмі MiSK. ` +
    `Створіть обліковий запис і переглядайте свої документи, рахунки та податки: ${o.link}\n\n` +
    `Доступ до компанії відкриється, коли бухгалтер підтвердить, що це Ви.`
  )
}

export function inviteEmailText(o: { company: string; person: string; days: number }): string {
  return (
    `Бухгалтерське бюро (${o.person}) перенесло облік компанії ${o.company} до програми MiSK.\n\n` +
    `Створіть обліковий запис (або увійдіть) кнопкою нижче. Ви побачите свої документи, рахунки, податки та ЄСВ, ` +
    `а документи зможете надсилати бухгалтеру фотографією або через WhatsApp.\n\n` +
    `Для безпеки доступ до компанії відкриється, коли бухгалтер підтвердить, що це Ви. ` +
    `Посилання діє ${o.days} днів.`
  )
}

export const INVITE_DAYS = 30

export const INVITE_STATUS_LABEL: Record<string, string> = {
  pending: 'wysłane – czeka na klienta',
  claimed: 'klient się zgłosił – potwierdź',
  confirmed: 'potwierdzone – klient ma dostęp',
  rejected: 'odrzucone',
  revoked: 'wycofane',
}

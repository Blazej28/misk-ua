/**
 * Dane firmy, która tworzy i prowadzi MiSKa. Używane na publicznej stronie /o-nas
 * i w wiedzy czatu MiSKa dla gości (lib/visitor-chat/knowledge.ts).
 *
 * Dane rejestrowe według KRS (wpis z 23.01.2026). Pole z wartością null nie jest pokazywane.
 */
export const COMPANY = {
  name: 'V TASK sp. z o.o.',
  /** adres kontaktowy (pomoc techniczna, pytania o program) */
  email: 'kontakt@mojasuperksiegowa.pl',
  emailHref: 'mailto:kontakt@mojasuperksiegowa.pl',
  /** telefon w sprawie pytań o program i wdrożenia */
  phone: '+48 731 282 923',
  phoneHref: 'tel:+48731282923',
  /** Czat WhatsApp z tym samym numerem. */
  whatsappHref: 'https://wa.me/48731282923',
  /** Publiczna strona główna MiSK w Polsce (przycisk „Strona główna” na logowaniu i rejestracji). */
  homeUrl: 'https://mojasuperksiegowa.pl/',
  /** Fanpage MiSK na Facebooku (link na publicznych stronach PL). */
  facebookUrl: 'https://www.facebook.com/mojasuperksiegowa',
  appUrl: 'https://vtask.app',
  appLabel: 'vtask.app',
  address: 'ul. Wiosny Ludów 46, 40-373 Katowice' as string | null,
  nip: '9542901862' as string | null,
  regon: '543801314' as string | null,
  krs: '0001219199' as string | null,
  board: [
    { name: 'Maritsa Mkrtchyan', role: 'Prezes Zarządu' },
    { name: 'Błażej Dąbrowski', role: 'Członek Zarządu, rozwój biznesu i partnerstw strategicznych' },
  ],
} as const

/** Wiersze danych rejestrowych, które są uzupełnione. */
export function companyRegistryLines(): string[] {
  const lines: string[] = []
  if (COMPANY.address) lines.push(`Adres: ${COMPANY.address}`)
  if (COMPANY.nip) lines.push(`NIP: ${COMPANY.nip}`)
  if (COMPANY.regon) lines.push(`REGON: ${COMPANY.regon}`)
  if (COMPANY.krs) lines.push(`KRS: ${COMPANY.krs}`)
  return lines
}

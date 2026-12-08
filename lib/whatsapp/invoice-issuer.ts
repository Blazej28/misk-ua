import { matchCompanyInText } from './company-match'
import { IW_ISSUER } from '@/lib/invoicing/invoice-wa-texts'

/**
 * Firma wystawiająca fakturę z prośby („Wystaw z Goldfisha fakturę dla firmy X …”).
 * Najpierw nazwa po „z / ze / od …” (wystawca), potem reszta wiadomości bez części o nabywcy –
 * żeby nabywca, który jest też firmą użytkownika, nie został wybrany jako wystawca.
 * `normalized` – tekst po normalizacji (małe litery, bez ogonków). Brak dopasowania → null (zostaje firma domyślna).
 */
export function invoiceIssuerCompany<T extends { id: string; name: string }>(
  normalized: string,
  companies: T[],
  senderName?: string | null,
): T | null {
  if (!companies.length) return null
  const from = normalized.match(IW_ISSUER.from)?.[1]
  if (from) {
    const c = matchCompanyInText(from, companies, [senderName])
    if (c) return c
  }
  const buyerAt = normalized.search(IW_ISSUER.buyer)
  const head = buyerAt > 0 ? normalized.slice(0, buyerAt) : buyerAt === 0 ? '' : normalized
  return head.trim() ? matchCompanyInText(head, companies, [senderName]) : null
}

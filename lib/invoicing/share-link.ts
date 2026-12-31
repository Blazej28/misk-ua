/**
 * Ważność publicznego linku do faktury (/f/[token], PDF/XML, załączniki, protokół, „Zapłać”).
 *
 * każdy link ma termin, niezależnie od tego, czy faktura jest opłacona – 180 dni od wystawienia
 * faktury albo od ostatniego udostępnienia (kolumna share_token_expires_at). Ponowne „Udostępnij” albo wysyłka
 * e-mailem (także przypomnienie) przedłuża ten sam link o kolejne 180 dni; po wygaśnięciu tworzy nowy link.
 * Link bez zapisanego terminu (sprzed tej zmiany) liczy 180 dni od daty wystawienia.
 * W aplikacji firma widzi swoje faktury zawsze, bez terminu.
 */

export const SHARE_LINK_DAYS = 180
const DAY_MS = 24 * 60 * 60 * 1000

const issuedAt = (issueDate?: string | null): number => {
  const t = Date.parse(`${String(issueDate ?? '').slice(0, 10)}T00:00:00Z`)
  return Number.isFinite(t) ? t : NaN
}

/** Termin linku tworzonego albo przedłużanego teraz: 180 dni od wystawienia, ale nie wcześniej niż 180 dni od dziś. */
export function shareLinkExpiry(issueDate?: string | null, now: Date = new Date()): string {
  const issued = issuedAt(issueDate)
  const base = Number.isFinite(issued) ? Math.max(issued, now.getTime()) : now.getTime()
  return new Date(base + SHARE_LINK_DAYS * DAY_MS).toISOString()
}

type ShareRow = { share_token_expires_at?: unknown; issue_date?: unknown; payment_status?: unknown }

/** Czy link wygasł. Bez terminu i bez daty wystawienia – wygasły (każdy link musi mieć termin). */
export function shareLinkExpired(inv: ShareRow, now: Date = new Date()): boolean {
  const stored = inv.share_token_expires_at ? Date.parse(String(inv.share_token_expires_at)) : NaN
  const issued = issuedAt(inv.issue_date ? String(inv.issue_date) : null)
  const exp = Number.isFinite(stored) ? stored : Number.isFinite(issued) ? issued + SHARE_LINK_DAYS * DAY_MS : NaN
  if (!Number.isFinite(exp)) return true
  return exp <= now.getTime()
}

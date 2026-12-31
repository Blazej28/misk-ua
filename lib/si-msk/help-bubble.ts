/**
 * Dymek „Czy mogę Ci w czymś pomóc?” przy ikonie MiSKi (components/si-msk/miska-help-bubble.tsx).
 *
 * Przypomina, że asystentka jest w rogu ekranu: przy 3 pierwszych logowaniach osoby (raz na logowanie),
 * a potem mniej więcej raz w miesiącu (30 dni od ostatniego pokazania). Gdy osoba odpowie
 * („Rozpocznij czat” albo „Nie, dziękuję”), już wie o MiSCe: kolejny dymek dopiero po 30 dniach.
 * Liczymy per osoba (tabela miska_help_bubble), nie per przeglądarka. Nigdy w „Widoku jako”.
 */

export const HELP_BUBBLE_FIRST_LOGINS = 3
export const HELP_BUBBLE_EVERY_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

export interface HelpBubbleRow {
  shown_count: number
  last_shown_at: string | null
  last_login_key: string | null
  answered_at: string | null
}

export type HelpBubbleAction = 'shown' | 'chat' | 'dismiss'

/** Czy przy tym logowaniu pokazać dymek. */
export function helpBubbleDue(row: HelpBubbleRow | null, loginKey: string, now = Date.now()): boolean {
  if (!row) return true
  // przy jednym logowaniu najwyżej raz
  if (row.last_login_key && row.last_login_key === loginKey) return false
  if (!row.answered_at && row.shown_count < HELP_BUBBLE_FIRST_LOGINS) return true
  const last = row.last_shown_at ? Date.parse(row.last_shown_at) : NaN
  if (!Number.isFinite(last)) return true
  return now - last >= HELP_BUBBLE_EVERY_DAYS * DAY_MS
}

/** Logowanie = jedna sesja: id z historii logowań, a dla starszych sesji jej czas wygaśnięcia (stały do wylogowania). */
export type HelpBubbleVariant = 'ogolny' | 'przepisy'

/** Na zmianę: pierwszy dymek ogólny, drugi o przepisach, trzeci ogólny… (liczone z pokazanych dymków osoby). */
export function helpBubbleVariant(row: Pick<HelpBubbleRow, 'shown_count'> | null): HelpBubbleVariant {
  return (row?.shown_count ?? 0) % 2 === 1 ? 'przepisy' : 'ogolny'
}

export function helpBubbleLoginKey(session: { sid?: string; exp: number }): string {
  return session.sid ? `sid:${session.sid}` : `exp:${session.exp}`
}

export function parseHelpBubbleAction(v: unknown): HelpBubbleAction | null {
  return v === 'shown' || v === 'chat' || v === 'dismiss' ? v : null
}

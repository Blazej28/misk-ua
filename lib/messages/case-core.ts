/**
 * Sprawy w Wiadomościach: rozmowa klienta z księgową (WhatsApp albo panel) ze statusem, przejęciem
 * przez księgową i licznikiem czasu oczekiwania. Czyste funkcje – bez bazy, do testów.
 *
 * Przebieg: klient pisze → MiSKa odpowiada sama albo przekazuje sprawę (oczekująca na księgową) →
 * księgowa może przejąć rozmowę (w trakcie – MiSKa wtedy nie odpowiada klientowi) → odpowiedź księgowej
 * (odpowiedziana) trafia do klienta tym kanałem, którym pisał → kolejna wiadomość klienta znowu czeka →
 * księgowa zamyka sprawę (zamknięta; nowa wiadomość klienta otwiera ją ponownie).
 */

export const CASE_STATUSES = ['new', 'waiting_accountant', 'in_progress', 'answered', 'closed'] as const
export type CaseStatus = (typeof CASE_STATUSES)[number]
export type CaseChannel = 'whatsapp' | 'app'
/** Kto jest autorem wiadomości w sprawie. */
export type AuthorKind = 'client' | 'ai' | 'accountant' | 'system'

export const STAFF_ROLES = ['accountant', 'accountant_admin'] as const

export function isCaseStatus(v: unknown): v is CaseStatus {
  return typeof v === 'string' && (CASE_STATUSES as readonly string[]).includes(v)
}

/** Role osoby w firmie z dostępu (PL ma listę wszystkich ról, SK/UA tylko najsilniejszą). */
export function caseRoles(a: { role: string | null; roles?: string[] }): (string | null)[] {
  return a.roles ?? [a.role]
}

/** Księgowa w tej firmie (albo superadmin) – może przejmować, odpowiadać jako księgowa i zmieniać status. */
export function isCaseStaff(roles: readonly (string | null | undefined)[], isSuperAdmin = false): boolean {
  return isSuperAdmin || roles.some(r => !!r && (STAFF_ROLES as readonly string[]).includes(r))
}

/** Statusy, w których klient czeka na księgową (liczymy czas i przypominamy). */
export function isWaiting(status: CaseStatus | null | undefined): boolean {
  return status === 'new' || status === 'waiting_accountant' || status === 'in_progress'
}

/** Czy MiSKa może sama odpowiedzieć klientowi: nie, gdy księgowa przejęła rozmowę (zabezpieczenie przed sprzecznymi odpowiedziami). */
export function aiMayAnswer(
  c: { case_status: CaseStatus | null; taken_over_by: string | null } | null | undefined,
): boolean {
  if (!c || !c.case_status) return true
  if (c.case_status === 'closed') return true
  return !c.taken_over_by
}

export interface CaseState {
  case_status: CaseStatus | null
  taken_over_by: string | null
  waiting_since: string | null
  first_response_at: string | null
}

/**
 * Zmiana sprawy po nowej wiadomości.
 * - klient: czeka na księgową (gdy księgowa przejęła rozmowę – „w trakcie”); licznik od pierwszej niedoczytanej wiadomości,
 * - księgowa: odpowiedziana, licznik stop, pierwsza odpowiedź zapamiętana,
 * - MiSKa (AI): odpowiedź AI nie zmienia statusu (sprawa nadal czeka na księgową, jeśli czekała),
 * - system: bez zmian.
 * Zwraca tylko pola do zmiany (puste = nic).
 */
export function caseAfterMessage(
  c: CaseState,
  kind: AuthorKind,
  at: string,
): Partial<CaseState> & { status_changed_at?: string; closed_at?: null } {
  if (kind === 'client') {
    const next: CaseStatus = c.taken_over_by ? 'in_progress' : 'waiting_accountant'
    const out: Partial<CaseState> & { status_changed_at?: string; closed_at?: null } = {}
    if (c.case_status !== next) {
      out.case_status = next
      out.status_changed_at = at
    }
    if (c.case_status === 'closed') out.closed_at = null
    if (!c.waiting_since || !isWaiting(c.case_status)) out.waiting_since = at
    return out
  }
  if (kind === 'accountant') {
    const out: Partial<CaseState> & { status_changed_at?: string } = { waiting_since: null }
    if (c.case_status !== 'answered' && c.case_status !== 'closed') {
      out.case_status = 'answered'
      out.status_changed_at = at
    }
    if (!c.first_response_at) out.first_response_at = at
    return out
  }
  return {}
}

/** Ręczna zmiana statusu przez księgową; null = niedozwolona. */
export function manualStatusChange(
  c: CaseState,
  to: CaseStatus,
  by: string,
  at: string,
): Record<string, unknown> | null {
  if (!isCaseStatus(to) || c.case_status === to) return null
  const out: Record<string, unknown> = { case_status: to, status_changed_at: at }
  if (to === 'closed') {
    out.closed_at = at
    out.waiting_since = null
    out.taken_over_by = null
    out.taken_over_at = null
  } else if (to === 'in_progress') {
    out.taken_over_by = c.taken_over_by ?? by
    if (!c.taken_over_by) out.taken_over_at = at
    out.assigned_to = c.taken_over_by ?? by
    if (!c.waiting_since) out.waiting_since = at
  } else if (to === 'answered') {
    out.waiting_since = null
  } else {
    // nowa / oczekująca: klient znowu czeka (licznik od teraz, jeśli nie liczył)
    if (!c.waiting_since) out.waiting_since = at
    out.closed_at = null
  }
  return out
}

/** Minuty oczekiwania od `since` do `now` (0, gdy brak). */
export function waitingMinutes(since: string | null | undefined, now = Date.now()): number {
  if (!since) return 0
  const t = new Date(since).getTime()
  if (!Number.isFinite(t)) return 0
  return Math.max(0, Math.floor((now - t) / 60_000))
}

/** „12 min”, „2 h 05 min”, „3 d 4 h” (jednostki z case-texts.ts – CASE_TIME_UNITS). */
export function formatWaiting(
  minutes: number,
  u: { min: string; h: string; d: string } = { min: 'min', h: 'h', d: 'd' },
): string {
  if (minutes < 60) return `${minutes} ${u.min}`
  const h = Math.floor(minutes / 60)
  if (h < 24) return `${h} ${u.h} ${String(minutes % 60).padStart(2, '0')} ${u.min}`
  const d = Math.floor(h / 24)
  return `${d} ${u.d} ${h % 24} ${u.h}`
}

/** Po ilu godzinach oczekiwania sprawa jest „nieobsłużona” (czerwony licznik, przypomnienie dla księgowej). */
export const CASE_OVERDUE_HOURS = 4

export function isOverdue(since: string | null | undefined, now = Date.now()): boolean {
  return waitingMinutes(since, now) >= CASE_OVERDUE_HOURS * 60
}

/** Przypomnienie o nieobsłużonej sprawie: po CASE_OVERDUE_HOURS i najwyżej raz na 24 h. */
export function needsReminder(
  c: { case_status: CaseStatus | null; waiting_since: string | null; reminded_at: string | null },
  now = Date.now(),
): boolean {
  if (!isWaiting(c.case_status) || !isOverdue(c.waiting_since, now)) return false
  if (!c.reminded_at) return true
  const r = new Date(c.reminded_at).getTime()
  const w = new Date(c.waiting_since as string).getTime()
  return r < w || now - r >= 24 * 3600_000
}

/**
 * Zabezpieczenie przed sprzecznymi odpowiedziami: księgowa odpowiada na stan rozmowy, który widziała.
 * Gdy od tego czasu doszła wiadomość klienta, MiSKi albo innej księgowej – pytamy, zanim wyślemy.
 */
export function conflictingSince(
  messages: {
    id: string
    created_at: string
    author_kind: AuthorKind | null
    sender_id: string | null
    internal?: boolean
  }[],
  lastSeenId: string | null | undefined,
  me: string,
): { id: string; author_kind: AuthorKind | null }[] {
  if (!lastSeenId) return []
  const idx = messages.findIndex(m => m.id === lastSeenId)
  if (idx < 0) return []
  return messages
    .slice(idx + 1)
    .filter(m => m.sender_id !== me && m.author_kind !== 'system' && !m.internal)
    .map(m => ({ id: m.id, author_kind: m.author_kind }))
}

/** Okno 24 h WhatsApp (Meta): swobodny tekst tylko do 24 h od ostatniej wiadomości klienta; później zatwierdzony szablon. */
export const WA_WINDOW_HOURS = 24
export function whatsappWindowOpen(lastIncomingAt: string | null | undefined, now = Date.now()): boolean {
  if (!lastIncomingAt) return false
  const t = new Date(lastIncomingAt).getTime()
  return Number.isFinite(t) && now - t < WA_WINDOW_HOURS * 3600_000
}

/** Wynik wysyłki na WhatsApp zapisany przy wiadomości księgowej. */
export type CaseDelivery = 'sent' | 'queued' | 'failed' | 'app'
export function deliveryFromSend(r: { ok: boolean; queued: boolean } | null): CaseDelivery {
  if (!r) return 'app'
  if (r.ok) return r.queued ? 'queued' : 'sent'
  return r.queued ? 'queued' : 'failed'
}

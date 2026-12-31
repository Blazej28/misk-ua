import { daysUntil } from './token-expiry-core'

/**
 * „KSeF klientów” → zakładka „Połączenia”: stan połączenia z KSeF jednej firmy klienta biura.
 * Część bez bazy – dane przygotowuje GET /api/office/ksef.
 */

export type KsefLinkState = 'ok' | 'expiring' | 'expired' | 'error' | 'none'

export interface KsefCredInput {
  kind: 'company_token' | 'accountant_cert' | 'user_token'
  can_read: boolean
  can_write: boolean
  valid_until: string | null
  last_error?: string | null
}

export interface KsefRunInput {
  /** running | ok | partial | error | skipped (ksef_integrations.last_auto_sync_status) */
  status: string
  started_at: string
  finished_at?: string | null
  message?: string | null
}

export interface KsefLinkStatus {
  state: KsefLinkState
  /** czym firma się łączy: token firmy, certyfikat księgowej, token osoby */
  via: KsefCredInput['kind'] | null
  canWrite: boolean
  validUntil: string | null
  /** dni do wygaśnięcia (ujemne = po terminie), null = bez daty */
  days: number | null
  lastRunAt: string | null
  lastRunMessage: string | null
  label: string
  next: string
}

/** Ostrzegamy 14 dni przed wygaśnięciem – tak jak przypomnienia o tokenie (lib/ksef/token-expiry-core.ts). */
export const KSEF_EXPIRY_WARN_DAYS = 14

export const KSEF_LINK_ORDER: Record<KsefLinkState, number> = { none: 0, expired: 1, error: 2, expiring: 3, ok: 4 }

export const KSEF_VIA_LABEL: Record<KsefCredInput['kind'], string> = {
  company_token: 'token firmy',
  accountant_cert: 'certyfikat księgowej',
  user_token: 'token osoby z firmy',
}

/** Poświadczenie z najdłuższą ważnością (bez daty = bezterminowe, najlepsze). */
function bestRead(creds: KsefCredInput[], today: string) {
  const read = creds.filter(c => c.can_read)
  const score = (c: KsefCredInput) => (c.valid_until ? daysUntil(c.valid_until, today) : Number.POSITIVE_INFINITY)
  return read.sort((a, b) => score(b) - score(a))[0] ?? null
}

export function ksefLinkStatus(creds: KsefCredInput[], lastRun: KsefRunInput | null, today: string): KsefLinkStatus {
  const best = bestRead(creds, today)
  const canWrite = creds.some(c => c.can_write && (!c.valid_until || daysUntil(c.valid_until, today) >= 0))
  const lastRunAt = lastRun ? (lastRun.finished_at ?? lastRun.started_at) : null
  const lastRunMessage = lastRun?.message ?? null
  const base = { canWrite, lastRunAt, lastRunMessage }
  if (!best)
    return {
      ...base,
      state: 'none',
      via: null,
      validUntil: null,
      days: null,
      label: 'Brak połączenia z KSeF',
      next: 'Klient łączy firmę przyciskiem „Połącz z KSeF” (Profil Zaufany, token albo certyfikat) albo księgowa podłącza swój certyfikat.',
    }
  const days = best.valid_until ? daysUntil(best.valid_until, today) : null
  const common = { ...base, via: best.kind, validUntil: best.valid_until, days }
  if (days != null && days < 0)
    return {
      ...common,
      state: 'expired',
      label: `Token wygasł ${-days} dni temu`,
      next: 'Faktury z KSeF nie są pobierane. Klient łączy firmę ponownie („Połącz z KSeF”) albo wkleja nowy token.',
    }
  if (lastRun && (lastRun.status === 'error' || lastRun.status === 'partial'))
    return {
      ...common,
      state: 'error',
      label: lastRun.status === 'error' ? 'Ostatnie pobieranie nie udało się' : 'Ostatnie pobieranie częściowe',
      next: 'Sprawdź komunikat i dostęp w Integracje → KSeF tej firmy.',
    }
  if (days != null && days <= KSEF_EXPIRY_WARN_DAYS)
    return {
      ...common,
      state: 'expiring',
      label: days === 0 ? 'Token wygasa dziś' : `Token wygasa za ${days} dni`,
      next: 'Poproś klienta o ponowne połączenie z KSeF przed terminem, żeby pobieranie się nie zatrzymało.',
    }
  return { ...common, state: 'ok', label: 'Połączenie działa', next: '' }
}

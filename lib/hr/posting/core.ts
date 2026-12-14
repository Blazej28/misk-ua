/**
 * Delegowanie pracowników za granicę: zaświadczenie A1 i zgłoszenie w kraju docelowym. Czyste funkcje, bez bazy
 * i bez tekstów (teksty kraju wersji: ./posting-texts.ts).
 *
 * Zasady wspólne dla UE/EOG/Szwajcarii (rozporządzenie 883/2004 i 987/2009, dyrektywa 96/71/WE ze zmianami):
 *  - delegowanie (art. 12): do 24 miesięcy, A1 potwierdza, że pracownik zostaje w ubezpieczeniu kraju wysyłającego,
 *  - praca w dwóch lub więcej państwach (art. 13): osobny wniosek o A1,
 *  - zgłoszenie delegowania w kraju docelowym przed rozpoczęciem pracy (każdy kraj ma własny portal).
 */
import { REMINDER_TIERS, dueTier, type ReminderTier, type TierStamps } from '@/lib/hr/documents/tiers'

export const POSTING_KINDS = ['posting', 'multi_state'] as const
export type PostingKind = (typeof POSTING_KINDS)[number]

export const A1_STATUSES = ['todo', 'applied', 'issued', 'refused', 'not_needed'] as const
export type A1Status = (typeof A1_STATUSES)[number]

export const DECLARATION_STATUSES = ['todo', 'submitted', 'not_needed'] as const
export type DeclarationStatus = (typeof DECLARATION_STATUSES)[number]

/** Branże, od których zależy obowiązek zgłoszenia (np. Niemcy: § 2a SchwarzArbG) i dodatkowe kasy (BUAK, carte BTP). */
export const POSTING_SECTORS = [
  'construction',
  'cleaning',
  'transport',
  'industry',
  'agriculture',
  'hospitality',
  'care',
  'other',
] as const
export type PostingSector = (typeof POSTING_SECTORS)[number]

/** Państwa UE, EOG i Szwajcaria – tam działa A1. */
export const A1_COUNTRIES = [
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'GR',
  'ES',
  'IE',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'DE',
  'PT',
  'RO',
  'SK',
  'SI',
  'SE',
  'HU',
  'IT',
  'PL',
  'NO',
  'IS',
  'LI',
  'CH',
] as const

export const isA1Country = (code: string | null | undefined) =>
  !!code && (A1_COUNTRIES as readonly string[]).includes(code.toUpperCase())

/** Delegowanie (art. 12) – maksymalnie 24 miesiące. */
export const MAX_POSTING_MONTHS = 24
/** Ile dni przed wyjazdem przypominamy o brakującym A1 albo zgłoszeniu. */
export const START_REMINDER_DAYS = 7
/** Od ilu dni przed wyjazdem pokazujemy „pilne” na liście. */
export const URGENT_DAYS = 14

export interface PostingRow {
  id: string
  host_country: string
  kind: PostingKind
  start_date: string
  end_date: string
  a1_status: A1Status
  a1_valid_from?: string | null
  a1_valid_until?: string | null
  declaration_status: DeclarationStatus
  a1_reminder_month_sent_at?: string | null
  a1_reminder_2w_sent_at?: string | null
  a1_reminder_week_sent_at?: string | null
  start_reminder_sent_at?: string | null
}

export type PostingAlert =
  'a1_missing' | 'a1_expired' | 'a1_expiring' | 'a1_short' | 'declaration_missing' | 'over_24m' | 'third_country_worker'

export type PostingPhase = 'planned' | 'active' | 'ended'

const DAY = 86_400_000
const ms = (d: string) => Date.parse(d.slice(0, 10) + 'T12:00:00Z')
export const daysBetween = (from: string, to: string) => Math.round((ms(to) - ms(from)) / DAY)

/** Pełne miesiące między datami (do limitu 24 miesięcy). */
export function monthsBetween(from: string, to: string) {
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = to.split('-').map(Number)
  return (y2 - y1) * 12 + (m2 - m1) + (d2 >= d1 - 1 ? 0 : -1)
}

export function postingPhase(p: Pick<PostingRow, 'start_date' | 'end_date'>, today: string): PostingPhase {
  if (today < p.start_date) return 'planned'
  if (today > p.end_date) return 'ended'
  return 'active'
}

/** Kraj docelowy wymaga zgłoszenia? (`hostRules` z tekstów kraju: false = brak ogólnego obowiązku). */
export function declarationNeeded(p: Pick<PostingRow, 'declaration_status'>, required: boolean) {
  return required && p.declaration_status === 'todo'
}

/**
 * Ostrzeżenia dla delegowania. `declarationRequired` – czy kraj docelowy ma ogólny obowiązek zgłoszenia,
 * `workerCitizenship` – obywatelstwo z Kadr (kod ISO), żeby ostrzec przy cudzoziemcu spoza UE/EOG.
 */
export function postingAlerts(
  p: PostingRow,
  today: string,
  opts: { declarationRequired: boolean; workerCitizenship?: string | null; a1Applies: boolean },
): PostingAlert[] {
  const out: PostingAlert[] = []
  const phase = postingPhase(p, today)
  if (phase === 'ended') return out
  const toStart = daysBetween(today, p.start_date)
  const soon = phase === 'active' || toStart <= URGENT_DAYS
  if (opts.a1Applies && p.a1_status !== 'not_needed') {
    if (p.a1_status !== 'issued') {
      if (soon) out.push('a1_missing')
    } else if (p.a1_valid_until) {
      if (p.a1_valid_until < today) out.push('a1_expired')
      else if (p.a1_valid_until < p.end_date) {
        out.push(daysBetween(today, p.a1_valid_until) <= REMINDER_TIERS.month ? 'a1_expiring' : 'a1_short')
      }
    }
  }
  if (declarationNeeded(p, opts.declarationRequired) && soon) out.push('declaration_missing')
  if (p.kind === 'posting' && monthsBetween(p.start_date, p.end_date) >= MAX_POSTING_MONTHS) out.push('over_24m')
  if (opts.workerCitizenship && !isA1Country(opts.workerCitizenship)) out.push('third_country_worker')
  return out
}

/** Data, od której liczymy przypomnienia o końcu A1: koniec A1, gdy wcześniej niż koniec delegowania. */
export function a1Deadline(p: PostingRow): string | null {
  if (p.a1_status !== 'issued' || !p.a1_valid_until) return null
  return p.a1_valid_until < p.end_date ? p.a1_valid_until : null
}

/** Który próg przypomnienia o końcu A1 wysłać dziś (30/14/7 dni). */
export function dueA1Reminder(p: PostingRow, today: string): ReminderTier | null {
  const d = a1Deadline(p)
  if (!d || today > p.end_date) return null
  const stamps: TierStamps = {
    month: p.a1_reminder_month_sent_at,
    two_weeks: p.a1_reminder_2w_sent_at,
    week: p.a1_reminder_week_sent_at,
  }
  return dueTier(daysBetween(today, d), stamps)
}

/** Przypomnienie przed wyjazdem: brak A1 albo zgłoszenia na `START_REMINDER_DAYS` dni przed startem (raz). */
export function dueStartReminder(
  p: PostingRow,
  today: string,
  opts: { declarationRequired: boolean; a1Applies: boolean },
): { a1: boolean; declaration: boolean } | null {
  if (p.start_reminder_sent_at) return null
  const toStart = daysBetween(today, p.start_date)
  if (toStart < 0 || toStart > START_REMINDER_DAYS) return null
  const a1 = opts.a1Applies && p.a1_status !== 'issued' && p.a1_status !== 'not_needed'
  const declaration = declarationNeeded(p, opts.declarationRequired)
  return a1 || declaration ? { a1, declaration } : null
}

export const A1_REMINDER_COLS = {
  month: 'a1_reminder_month_sent_at',
  two_weeks: 'a1_reminder_2w_sent_at',
  week: 'a1_reminder_week_sent_at',
}

/** Kolumny zapisywane z formularza (wszystko inne ustawia serwer). */
export const POSTING_TEXT_FIELDS = [
  'person_name',
  'sector',
  'job_title',
  'work_description',
  'client_name',
  'client_address',
  'client_tax_id',
  'work_address',
  'contact_name',
  'contact_address',
  'contact_phone',
  'docs_place',
  'a1_number',
  'declaration_ref',
  'notes',
] as const
export const POSTING_DATE_FIELDS = [
  'start_date',
  'end_date',
  'a1_applied_at',
  'a1_valid_from',
  'a1_valid_until',
  'declaration_submitted_at',
] as const

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Oczyszczenie danych z formularza. Zwraca wiersz albo `error` (klucz błędu z tekstów kraju). */
export function sanitizePosting(
  b: Record<string, unknown>,
): { row: Record<string, string | null>; error?: undefined } | { error: 'person' | 'country' | 'dates' } {
  const row: Record<string, string | null> = {}
  for (const k of POSTING_TEXT_FIELDS) {
    const v = typeof b[k] === 'string' ? (b[k] as string).trim().slice(0, k === 'notes' ? 4000 : 500) : ''
    row[k] = v || null
  }
  for (const k of POSTING_DATE_FIELDS) {
    const v = typeof b[k] === 'string' ? (b[k] as string).slice(0, 10) : ''
    row[k] = DATE.test(v) ? v : null
  }
  const country = String(b.host_country ?? '')
    .trim()
    .toUpperCase()
  if (!/^[A-Z]{2}$/.test(country)) return { error: 'country' }
  row.host_country = country
  if (!row.person_name) return { error: 'person' }
  if (!row.start_date || !row.end_date || row.end_date < row.start_date) return { error: 'dates' }
  row.kind = (POSTING_KINDS as readonly string[]).includes(String(b.kind)) ? String(b.kind) : 'posting'
  row.a1_status = (A1_STATUSES as readonly string[]).includes(String(b.a1_status)) ? String(b.a1_status) : 'todo'
  row.declaration_status = (DECLARATION_STATUSES as readonly string[]).includes(String(b.declaration_status))
    ? String(b.declaration_status)
    : 'todo'
  if (row.sector && !(POSTING_SECTORS as readonly string[]).includes(row.sector)) row.sector = 'other'
  return { row }
}

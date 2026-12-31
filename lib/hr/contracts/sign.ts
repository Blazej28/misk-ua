import { SR } from '@/lib/hr/contracts/register-texts'

/**
 * Podpisy umów w Kadrach i dopasowanie wgranych plików umów do osób z kartoteki.
 *
 * Stan podpisu (attendance_workers.contract_sign_status):
 *  - to_sign: umowa wgrana do podpisu, czeka na podpis pracownika i właściciela,
 *  - signed: obie strony podpisały, trzeba jeszcze wgrać skan podpisanej umowy,
 *  - scanned: skan podpisanej umowy jest w programie (koniec),
 *  - null: nie śledzimy (np. stare umowy).
 * Przypomnienia idą co SIGN_REMINDER_EVERY_DAYS (7) dni (pierwsze po tylu dniach od przygotowania), dopóki nie ma skanu
 * albo ktoś z uprawnieniem Kadry nie wyłączy pilnowania („Nie pilnuj podpisu”). Wysyłkę i historię robi sign-reminders.ts.
 */

export const SIGN_STATUSES = ['to_sign', 'signed', 'scanned'] as const
export type SignStatus = (typeof SIGN_STATUSES)[number]

export const SIGN_LABELS: Record<SignStatus, string> = {
  to_sign: 'Do podpisu',
  signed: 'Podpisana, brak skanu',
  scanned: 'Skan podpisanej wgrany',
}

/** Co ile dni przypomnienie o brakującej podpisanej umowie (pierwsze po tylu dniach od przygotowania umowy). */
export const SIGN_REMINDER_EVERY_DAYS = SR.everyDays
/** Ręczne „Przypomnij teraz” – blokada podwójnego kliknięcia / dubli z cronem. */
export const MANUAL_REMINDER_GAP_MS = 10 * 60_000

export const isSignPending = (s: string | null | undefined): s is 'to_sign' | 'signed' =>
  s === 'to_sign' || s === 'signed'

type SignState = {
  contract_sign_status?: string | null
  contract_sign_since?: string | null
  contract_sign_reminder_sent_at?: string | null
}
const EVERY_MS = () => SIGN_REMINDER_EVERY_DAYS * 86_400_000
const SLACK_MS = 3_600_000 // godzina luzu na przesunięcia crona

/** Czy dziś wysłać przypomnienie o podpisie / skanie tej umowy. */
export function dueSignatureReminder(w: SignState, now = Date.now()): boolean {
  if (!isSignPending(w.contract_sign_status)) return false
  const last = w.contract_sign_reminder_sent_at ?? w.contract_sign_since
  if (!last) return true
  return now - Date.parse(last) >= EVERY_MS() - SLACK_MS
}

/** Kiedy przyjdzie kolejne automatyczne przypomnienie (null = umowa nie czeka na podpis). */
export function nextSignReminderAt(w: SignState, now = Date.now()): string | null {
  if (!isSignPending(w.contract_sign_status)) return null
  const last = w.contract_sign_reminder_sent_at ?? w.contract_sign_since
  const t = last ? Date.parse(last) + EVERY_MS() : now
  return new Date(Math.max(t, now)).toISOString()
}

/** Czy ręczne „Przypomnij teraz” jest dozwolone (bez dubli: ostatnie co najmniej 10 minut temu). */
export function manualReminderAllowed(w: SignState, now = Date.now()): boolean {
  if (!isSignPending(w.contract_sign_status)) return false
  const last = w.contract_sign_reminder_sent_at
  return !last || now - Date.parse(last) >= MANUAL_REMINDER_GAP_MS
}

/** Przypomnienie dla firmy: „nadal brakuje podpisanej umowy pracownika … w firmie …”. */
export function signatureReminderMessage(
  people: { first_name: string; last_name: string; contract_sign_status: string | null }[],
  companyName = '',
) {
  const names = people.map(p => `${p.first_name} ${p.last_name}`.trim())
  const company = companyName.trim() || '—'
  const text = SR.message(names, company)
  return {
    title: SR.notifTitle(names.length),
    /** dzwonek i e-mail */
    body: `${text}\n${SR.panelTail}`,
    /** WhatsApp – odpowiedź zdjęciem trafia do właściwej osoby */
    whatsapp: `${text} ${SR.whatsappTail(names.length)}`,
  }
}

// dopasowanie pliku umowy do osoby z kartoteki

export interface MatchWorker {
  id: string
  first_name: string
  last_name: string
  pesel?: string | null
  contract_number?: string | null
}

export interface MatchInput {
  first_name?: string | null
  last_name?: string | null
  pesel?: string | null
  contract_number?: string | null
  file_name?: string | null
}

export interface MatchResult {
  worker_id: string | null
  sure: boolean
  reason: string
}

/** Małe litery, bez polskich znaków i znaków specjalnych. */
export const norm = (s: string | null | undefined) =>
  (s ?? '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const tokens = (s: string | null | undefined) => norm(s).split(' ').filter(Boolean)
const numKey = (s: string | null | undefined) => norm(s).replace(/ /g, '')

function lev(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return 2
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = tmp
    }
  }
  return prev[b.length]
}

/** Nazwisko (może być dwuczłonowe) pasuje do słów z umowy. */
const hasAll = (needle: string, hay: string[]) =>
  tokens(needle).length > 0 && tokens(needle).every(t => hay.includes(t))
const similar = (needle: string, hay: string[]) =>
  tokens(needle).length > 0 && tokens(needle).every(t => hay.some(h => h === t || (t.length >= 5 && lev(t, h) <= 1)))

/**
 * Kogo dotyczy umowa: najpierw PESEL, potem numer umowy, potem imię i nazwisko, na końcu nazwa pliku.
 * `sure` = można zapisać bez pytania; inaczej użytkownik potwierdza ręcznie.
 */
export function matchWorker(input: MatchInput, workers: MatchWorker[]): MatchResult {
  const names = [...tokens(input.first_name), ...tokens(input.last_name)]
  const nameFits = (w: MatchWorker) => hasAll(w.last_name, names)

  const pesel = (input.pesel ?? '').replace(/\D/g, '')
  if (pesel.length === 11) {
    const w = workers.find(x => x.pesel === pesel)
    if (w) {
      const ok = !names.length || nameFits(w)
      return { worker_id: w.id, sure: ok, reason: ok ? 'PESEL' : 'PESEL zgodny, ale nazwisko w umowie inne' }
    }
  }

  const no = numKey(input.contract_number)
  if (no.length >= 3) {
    const hits = workers.filter(x => numKey(x.contract_number) === no)
    if (hits.length === 1) {
      const ok = !names.length || nameFits(hits[0])
      return {
        worker_id: hits[0].id,
        sure: ok,
        reason: ok ? 'numer umowy' : 'numer umowy zgodny, ale nazwisko w umowie inne',
      }
    }
  }

  if (names.length) {
    const full = workers.filter(w => hasAll(w.last_name, names) && hasAll(w.first_name, names))
    if (full.length === 1) return { worker_id: full[0].id, sure: true, reason: 'imię i nazwisko' }
    if (full.length > 1) return { worker_id: full[0].id, sure: false, reason: 'kilka osób o tym imieniu i nazwisku' }
    const last = workers.filter(w => hasAll(w.last_name, names))
    if (last.length === 1) return { worker_id: last[0].id, sure: false, reason: 'zgadza się tylko nazwisko' }
    const close = workers.filter(w => similar(w.last_name, names) && similar(w.first_name, names))
    if (close.length === 1)
      return { worker_id: close[0].id, sure: false, reason: 'podobne imię i nazwisko (inna pisownia)' }
  }

  const file = tokens((input.file_name ?? '').replace(/\.[a-z0-9]+$/i, ''))
  if (file.length) {
    const hits = workers.filter(w => hasAll(w.last_name, file))
    if (hits.length === 1) return { worker_id: hits[0].id, sure: false, reason: 'nazwisko z nazwy pliku' }
  }
  return { worker_id: null, sure: false, reason: 'nie rozpoznano osoby' }
}

/**
 * Które pola umowy zapisać w kartotece. Zasada: nowsza umowa nadpisuje daty i numer,
 * starsza (zaczyna się przed obecną) tylko uzupełnia puste pola.
 */
export function contractUpdate(
  current: {
    contract_number?: string | null
    contract_date?: string | null
    contract_start?: string | null
    contract_end?: string | null
    hourly_rate?: number | null
  },
  read: {
    contract_number?: string | null
    contract_date?: string | null
    contract_start?: string | null
    contract_end?: string | null
    hourly_rate?: number | null
  },
): { update: Record<string, string | number>; older: boolean } {
  const start = read.contract_start || read.contract_date || null
  const older = !!(start && current.contract_start && start < current.contract_start)
  const update: Record<string, string | number> = {}
  for (const k of ['contract_number', 'contract_date', 'contract_start', 'contract_end'] as const) {
    const v = k === 'contract_start' ? start : read[k]
    if (!v) continue
    if (older ? !current[k] : current[k] !== v) update[k] = v
  }
  if (read.hourly_rate && read.hourly_rate > 0 && !older && current.hourly_rate !== read.hourly_rate)
    update.hourly_rate = read.hourly_rate
  return { update, older }
}

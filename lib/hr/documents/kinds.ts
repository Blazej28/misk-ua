import { REMINDER_TIERS, dueTier, type ReminderTier } from './tiers'

/** Rodzaje dokumentów w kartotece pracownika (attendance_worker_documents.kind) i ich nazwy. */
export const KIND_LABELS: Record<string, string> = {
  contract: 'Umowa',
  annex: 'Aneks',
  pit2: 'PIT-2',
  statement: 'Oświadczenie',
  id: 'Dokument tożsamości',
  medical: 'Badania lekarskie (medycyna pracy)',
  height_work: 'Badania wysokościowe',
  psychotech: 'Badania psychotechniczne',
  sanitary: 'Orzeczenie sanitarno-epidemiologiczne',
  license: 'Inne uprawnienia zawodowe (spawacz, koparka…)',
  udt_operator: 'Zaświadczenie UDT operatora (wózki, podesty, żurawie…)',
  sep: 'Świadectwo kwalifikacyjne SEP (elektryczne, gazowe)',
  driving_license: 'Prawo jazdy',
  operator_authorization: 'Upoważnienie pracodawcy do obsługi urządzenia',
  certificate: 'Certyfikat',
  training: 'Szkolenie / BHP',
  diploma: 'Dyplom / świadectwo ukończenia szkoły',
  residence_card: 'Karta pobytu / wiza',
  work_permit: 'Zezwolenie na pracę / oświadczenie o powierzeniu pracy',
  passport: 'Paszport',
  garnishment: 'Zajęcie komornicze',
  sick_leave: 'Zwolnienie lekarskie (L4)',
  termination: 'Wypowiedzenie / rozwiązanie umowy',
  work_certificate: 'Świadectwo pracy',
  leave_request: 'Wniosek urlopowy',
  required_other: 'Inny wymagany dokument',
  other: 'Inny',
}
export const KINDS = Object.keys(KIND_LABELS)

/**
 * Dokumenty dodatkowe: badania, kwalifikacje i dokumenty pobytowe. Mają zwykle datę ważności,
 * w kartotece są w osobnej sekcji, a program przypomina 30, 14 i 7 dni przed ich wygaśnięciem.
 */
/**
 * Uprawnienia do obsługi sprzętu: посвідчення оператора (UDT w PL), наказ про допуск, група з електробезпеки (SEP w PL), посвідчення водія.
 * Посвідчення i накази łączą się z оглядами обладнання (lib/equipment) – „Допущені оператори”.
 */
export const OPERATOR_KINDS = ['udt_operator', 'operator_authorization', 'sep', 'driving_license']

export const EXTRA_GROUPS: { label: string; kinds: string[] }[] = [
  { label: 'Badania', kinds: ['medical', 'height_work', 'psychotech', 'sanitary'] },
  { label: 'Uprawnienia do obsługi sprzętu', kinds: OPERATOR_KINDS },
  { label: 'Kwalifikacje', kinds: ['license', 'certificate', 'training', 'diploma'] },
  { label: 'Pobyt i legalizacja pracy', kinds: ['residence_card', 'work_permit', 'passport'] },
  { label: 'Inne wymagane dokumenty', kinds: ['required_other'] },
]
export const EXTRA_KINDS = EXTRA_GROUPS.flatMap(g => g.kinds)
export const isExtraKind = (k: string) => EXTRA_KINDS.includes(k)

/**
 * Rodzaje, których ważność trzymamy też w kartotece osoby (i tam przypominamy):
 * badania lekarskie → „Orzeczenie ważne do”, karta pobytu → „Pobyt ważny do”, zezwolenie → „Praca ważna do”.
 */
export const WORKER_DATE_FIELD: Record<string, 'medical_exam_valid_until' | 'stay_valid_until' | 'work_valid_until'> = {
  medical: 'medical_exam_valid_until',
  residence_card: 'stay_valid_until',
  work_permit: 'work_valid_until',
}

/** Rodzaje bez daty ważności z natury (dyplom); przy nich pole „ważny do” jest opcjonalne i domyślnie puste. */
export const NO_EXPIRY_KINDS = ['diploma']

/** Typowa ważność w latach (podpowiedź w formularzu, nie reguła). */
export const TYPICAL_YEARS: Record<string, number> = {
  medical: 2,
  height_work: 1,
  psychotech: 5,
  license: 5,
  // повторна перевірка знань операторів і з електробезпеки – щороку
  udt_operator: 1,
  sep: 1,
  training: 3,
  residence_card: 3,
}

/** Dokumentacja pracownicza: umowy, aneksy, wypowiedzenia i świadectwa pracy chronimy przed usunięciem. */
export const RETAINED_KINDS = ['contract', 'annex', 'termination', 'work_certificate']
/** Ile lat przechowujemy dokumentację po zakończeniu współpracy (art. 94 pkt 9b KP: 10 lat). */
export const RETENTION_YEARS = 10
/** Pomyłkowo wgrany plik można usunąć przez pierwsze 24 godziny. */
export const DELETE_GRACE_MS = 24 * 60 * 60 * 1000

/** Czy plik można jeszcze usunąć (dokumentacja pracownicza tylko tuż po wgraniu). */
export function canDeleteDocument(d: { kind: string; created_at: string }, now = Date.now()) {
  if (!RETAINED_KINDS.includes(d.kind)) return true
  return now - Date.parse(d.created_at) < DELETE_GRACE_MS
}

/** Do kiedy przechowujemy kartotekę: koniec roku zakończenia współpracy + 10 lat. */
export function keepUntilYear(end: string | null | undefined, today: string) {
  const year = Number((end && end < today ? end : today).slice(0, 4))
  return year + RETENTION_YEARS
}

const days = (date: string, today: string) => Math.round((Date.parse(date + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86_400_000)
const plDate = (d: string) => d.split('-').reverse().join('.')

export const EXPIRY_REMINDER_DAYS = REMINDER_TIERS

export type ExpiryStatus = 'expired' | 'expiring' | 'ok' | 'none' | 'replaced'

/** Stan ważności dokumentu: wygasł, kończy się w 30 dni, ważny, bez terminu, zastąpiony nowszym. */
export function expiryStatus(d: { valid_until?: string | null; replaced_by?: string | null }, today: string): { status: ExpiryStatus; days: number | null } {
  if (d.replaced_by) return { status: 'replaced', days: null }
  if (!d.valid_until) return { status: 'none', days: null }
  const n = days(d.valid_until, today)
  if (n < 0) return { status: 'expired', days: n }
  if (n <= EXPIRY_REMINDER_DAYS.month) return { status: 'expiring', days: n }
  return { status: 'ok', days: n }
}

const when = (n: number) => (n === 0 ? 'dziś' : n === 1 ? 'jutro' : `za ${n} dni`)

export function expiryText(s: { status: ExpiryStatus; days: number | null }, until?: string | null) {
  if (s.status === 'replaced') return 'zastąpiony nowszym'
  if (s.status === 'none' || !until) return 'bezterminowo'
  if (s.status === 'expired') return `wygasł ${plDate(until)}`
  if (s.status === 'expiring') return `ważny do ${plDate(until)} (${when(s.days ?? 0)})`
  return `ważny do ${plDate(until)}`
}

/** Które przypomnienie wysłać dziś (raz 30, raz 14 i raz 7 dni przed). Odrzucony odczyt nie przypomina. */
export function dueExpiryReminder(
  d: {
    kind: string
    valid_until: string | null
    replaced_by?: string | null
    review_status?: string | null
    expiry_reminder_month_sent_at?: string | null
    expiry_reminder_2w_sent_at?: string | null
    expiry_reminder_week_sent_at?: string | null
  },
  today: string,
): ReminderTier | null {
  // ważność z kartoteki osoby ma własne przypomnienia (badania, pobyt, praca)
  if (!d.valid_until || d.replaced_by || WORKER_DATE_FIELD[d.kind] || d.review_status === 'rejected') return null
  return dueTier(days(d.valid_until, today), {
    month: d.expiry_reminder_month_sent_at,
    two_weeks: d.expiry_reminder_2w_sent_at,
    week: d.expiry_reminder_week_sent_at,
  })
}

export function docDisplayName(d: { kind: string; title?: string | null; name: string }) {
  return d.title?.trim() || KIND_LABELS[d.kind] || d.name
}

export function expiryReminderMessage(
  d: { kind: string; title?: string | null; name: string; doc_number?: string | null; valid_until: string },
  person: string,
  today: string,
) {
  const n = days(d.valid_until, today)
  const what = docDisplayName(d)
  return {
    title: `${what} traci ważność ${when(n)}: ${person}`,
    body: `${what}${d.doc_number ? ` nr ${d.doc_number}` : ''} (${person}) jest ważny do ${plDate(d.valid_until)} (${when(n)}). Zaplanuj odnowienie, a nowy dokument dodaj w kartotece przyciskiem „Odnów”.`,
  }
}

/**
 * Badania i dozór sprzętu: badania techniczne, UDT (dozór techniczny), legalizacja tachografu, pomiary elektryczne,
 * przeglądy serwisowe – z terminem następnego badania i przypomnieniami 30, 14 i 7 dni wcześniej.
 * Badanie jest przypięte do sprzętu: auta (Pojazdy), narzędzia / maszyny (Narzędzia), przedmiotu leasingu albo
 * do sprzętu wpisanego tylko nazwą. Uprawnienia osób do obsługi są w kartotece pracownika (Kadry).
 * Czyste funkcje bez importów serwerowych, wspólne dla PL, SK i UA (teksty i słowa kraju w lib/equipment/texts.ts).
 */

export const INSPECTION_KINDS = [
  'technical',
  'udt_periodic',
  'udt_adhoc',
  'tachograph',
  'electrical',
  'service',
  'other',
] as const
export type InspectionKind = (typeof INSPECTION_KINDS)[number]

/** Badania dozoru technicznego – przy nich liczy się rodzaj urządzenia i uprawnienia operatorów. */
export const SUPERVISION_KINDS: InspectionKind[] = ['udt_periodic', 'udt_adhoc']

export const SUBJECT_KINDS = ['vehicle', 'tool', 'lease', 'other'] as const
export type SubjectKind = (typeof SUBJECT_KINDS)[number]

/** Rodzaj urządzenia (do dopasowania uprawnień operatora). */
export const DEVICE_CATEGORIES = ['forklift', 'platform', 'crane', 'hoist', 'pressure', 'other'] as const
export type DeviceCategory = (typeof DEVICE_CATEGORIES)[number]

/** Rodzaje dokumentów w kartotece pracownika, które dają prawo obsługi urządzenia. */
export const OPERATOR_DOC_KINDS = ['udt_operator', 'operator_authorization'] as const

export type InspectionStatus = 'valid' | 'expiring' | 'expired' | 'none'

export interface EquipmentInspection {
  id: string
  subjectKind: SubjectKind
  subjectId: string | null
  subjectName: string
  kind: InspectionKind
  deviceCategory: DeviceCategory | null
  registryNumber: string | null
  inspector: string | null
  lastDate: string | null
  /** termin następnego badania; null = bez terminu */
  dueDate: string | null
  notes: string | null
  documentId: string | null
  fileName: string | null
  fileUrl: string | null
  createdAt: string
}

/** Sprzęt do wyboru w formularzu (auto, narzędzie, przedmiot leasingu). */
export interface EquipmentSubject {
  kind: SubjectKind
  id: string
  name: string
}

/** Osoba z ważnym uprawnieniem do obsługi (z kartoteki pracownika). */
export interface QualifiedOperator {
  workerId: string
  name: string
  docKind: string
  title: string | null
  validUntil: string | null
}

/** Przypomnienia przed terminem badania: 30, 14 i 7 dni (jak dokumenty w Kadrach). */
export const INSPECTION_REMINDER_DAYS = [30, 14, 7] as const
/** „Termin się zbliża” na liście: do 30 dni przed terminem. */
export const EXPIRING_DAYS = 30

const ISO = /^\d{4}-\d{2}-\d{2}$/
export function isIso(v: unknown): v is string {
  if (typeof v !== 'string' || !ISO.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

export function addDaysIso(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + months, 1))
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()
  t.setUTCDate(Math.min(d, last))
  return t.toISOString().slice(0, 10)
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

export const isInspectionKind = (v: unknown): v is InspectionKind =>
  typeof v === 'string' && (INSPECTION_KINDS as readonly string[]).includes(v)
export const isSubjectKind = (v: unknown): v is SubjectKind =>
  typeof v === 'string' && (SUBJECT_KINDS as readonly string[]).includes(v)
export const isDeviceCategory = (v: unknown): v is DeviceCategory =>
  typeof v === 'string' && (DEVICE_CATEGORIES as readonly string[]).includes(v)
export const isSupervision = (k: InspectionKind) => SUPERVISION_KINDS.includes(k)

export function inspectionStatus(dueDate: string | null, today: string): InspectionStatus {
  if (!dueDate) return 'none'
  const d = daysBetween(today, dueDate)
  if (d < 0) return 'expired'
  return d <= EXPIRING_DAYS ? 'expiring' : 'valid'
}

/** Kolejność: najbliższy termin (także po terminie) na górze, bez terminu na końcu. */
export function sortInspections<T extends { dueDate: string | null; subjectName: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate) || a.subjectName.localeCompare(b.subjectName)
    if (a.dueDate) return -1
    if (b.dueDate) return 1
    return a.subjectName.localeCompare(b.subjectName)
  })
}

/** Dni przypomnień (RRRR-MM-DD), które jeszcze nie minęły (dziś też się liczy). */
export function reminderDates(dueDate: string | null, today: string): { date: string; days: number }[] {
  if (!dueDate || dueDate < today) return []
  return INSPECTION_REMINDER_DAYS.map(days => ({ date: addDaysIso(dueDate, -days), days })).filter(r => r.date >= today)
}

/** Propozycja terminu następnego badania z daty ostatniego i typowego okresu (miesiące) – gdy termin pusty. */
export function suggestDueDate(lastDate: string | null, months: number | null | undefined): string | null {
  if (!lastDate || !isIso(lastDate) || !months) return null
  return addMonthsIso(lastDate, months)
}

/** Małe litery bez znaków diakrytycznych (ł → l). */
export function plainText(s: string): string {
  return s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '')
}

/** Rodzaj urządzenia z nazwy sprzętu / opisu (słowa kraju w EQUIPMENT_WORDS.categories). */
export function guessDeviceCategory(text: string, words: Record<DeviceCategory, string[]>): DeviceCategory | null {
  const p = plainText(text)
  for (const c of DEVICE_CATEGORIES) if (c !== 'other' && words[c].some(w => p.includes(plainText(w)))) return c
  return null
}

/**
 * Czy dokument z kartoteki (zaświadczenie UDT, upoważnienie pracodawcy) pozwala obsługiwać urządzenie danego rodzaju.
 * Upoważnienie do konkretnego urządzenia (nazwa sprzętu w tytule) też się liczy. Rodzaj „other” albo brak rodzaju
 * – liczy się każde ważne uprawnienie operatora.
 */
export function operatorMatches(
  doc: { title: string | null; notes?: string | null },
  category: DeviceCategory | null,
  subjectName: string,
  words: Record<DeviceCategory, string[]>,
): boolean {
  if (!category || category === 'other') return true
  const p = plainText(`${doc.title ?? ''} ${doc.notes ?? ''}`)
  if (words[category].some(w => p.includes(plainText(w)))) return true
  const name = plainText(subjectName).trim()
  return name.length >= 4 && p.includes(name)
}

/** Imię i nazwisko bez wielkości liter, znaków i kolejności słów (do porównania „Kowalski Jan” = „jan kowalski”). */
export function nameKey(s: string | null | undefined): string {
  return plainText(String(s ?? ''))
    .replace(/[^a-z0-9а-яіїєґ ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(' ')
}

const str = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null
  const t = v.trim().replace(/\s+/g, ' ')
  return t ? t.slice(0, max) : null
}

export type InspectionInputError = 'subject' | 'dates'

export interface InspectionInput {
  subjectKind: SubjectKind
  subjectId: string | null
  subjectName: string
  kind: InspectionKind
  deviceCategory: DeviceCategory | null
  registryNumber: string | null
  inspector: string | null
  lastDate: string | null
  dueDate: string | null
  notes: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Dane z formularza: sprzęt (wybrany albo wpisany nazwą) wymagany, daty RRRR-MM-DD albo puste. */
export function cleanInspectionInput(
  b: Record<string, unknown>,
  typicalMonths: Partial<Record<InspectionKind, number>> = {},
): { ok: true; value: InspectionInput } | { ok: false; error: InspectionInputError } {
  const subjectKind: SubjectKind = isSubjectKind(b.subject_kind) ? b.subject_kind : 'other'
  const subjectId =
    subjectKind !== 'other' && typeof b.subject_id === 'string' && UUID.test(b.subject_id) ? b.subject_id : null
  const subjectName = str(b.subject_name, 200)
  if (!subjectName || (subjectKind !== 'other' && !subjectId)) return { ok: false, error: 'subject' }
  const date = (v: unknown) => (v === '' || v === null || v === undefined ? null : v)
  const last = date(b.last_date)
  const due = date(b.due_date)
  if ((last !== null && !isIso(last)) || (due !== null && !isIso(due))) return { ok: false, error: 'dates' }
  const kind: InspectionKind = isInspectionKind(b.kind) ? b.kind : 'other'
  return {
    ok: true,
    value: {
      subjectKind,
      subjectId,
      subjectName,
      kind,
      deviceCategory: isSupervision(kind) && isDeviceCategory(b.device_category) ? b.device_category : null,
      registryNumber: str(b.registry_number, 60),
      inspector: str(b.inspector, 200),
      lastDate: last as string | null,
      dueDate: (due as string | null) ?? suggestDueDate(last as string | null, typicalMonths[kind]),
      notes: str(b.notes, 1000),
    },
  }
}

/** Data jak w kraju wersji: 31.12.2026. */
export const dmy = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '')

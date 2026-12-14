/**
 * Licencje firmy (licencja transportowa, oprogramowania, koncesja, zezwolenie, uprawnienie, certyfikat):
 * rodzaj dokumentu „Licencja” w Moich dokumentach + zakładka „Licencje” z numerem, wydawcą i datą ważności.
 * Czyste funkcje bez importów serwerowych, wspólne dla PL, SK i UA (teksty i słowa kraju w lib/licenses/texts.ts).
 */

export const LICENSE_TYPES = ['transport', 'software', 'concession', 'permit', 'certificate', 'other'] as const
export type LicenseType = (typeof LICENSE_TYPES)[number]

export type LicenseStatus = 'valid' | 'expiring' | 'expired' | 'indefinite'

export interface CompanyLicense {
  id: string
  name: string
  type: LicenseType
  number: string | null
  issuer: string | null
  validFrom: string | null
  /** null = bezterminowa */
  validUntil: string | null
  notes: string | null
  documentId: string | null
  fileName: string | null
  fileUrl: string | null
  createdAt: string
}

/** Dokument z rodzajem „Licencja”, który nie ma jeszcze wpisu w zakładce Licencje (np. po „Zmień rodzaj”). */
export interface LicenseDocument {
  id: string
  fileName: string
  fileUrl: string | null
  createdAt: string
}

/** Dane licencji odczytane z dokumentu przez AI (albo wpisane w formularzu). */
export interface LicenseData {
  name: string | null
  type: LicenseType
  number: string | null
  issuer: string | null
  validFrom: string | null
  validUntil: string | null
}

/** Przypomnienia przed końcem ważności: 60, 30 i 7 dni (licencje odnawia się zwykle z wyprzedzeniem). */
export const LICENSE_REMINDER_DAYS = [60, 30, 7] as const
/** „Wygasa wkrótce” na liście: do 60 dni przed końcem. */
export const EXPIRING_DAYS = 60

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

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

export const isLicenseType = (v: unknown): v is LicenseType =>
  typeof v === 'string' && (LICENSE_TYPES as readonly string[]).includes(v)

export function licenseStatus(validUntil: string | null, today: string): LicenseStatus {
  if (!validUntil) return 'indefinite'
  const d = daysBetween(today, validUntil)
  if (d < 0) return 'expired'
  return d <= EXPIRING_DAYS ? 'expiring' : 'valid'
}

/** Kolejność na liście: najpierw wygasłe i wygasające (najbliższy koniec), potem ważne, na końcu bezterminowe. */
export function sortLicenses<T extends { validUntil: string | null; name: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    if (a.validUntil && b.validUntil) return a.validUntil.localeCompare(b.validUntil) || a.name.localeCompare(b.name)
    if (a.validUntil) return -1
    if (b.validUntil) return 1
    return a.name.localeCompare(b.name)
  })
}

/** Dni przypomnień (RRRR-MM-DD), które jeszcze nie minęły (dziś też się liczy). */
export function reminderDates(validUntil: string | null, today: string): { date: string; days: number }[] {
  if (!validUntil || validUntil < today) return []
  return LICENSE_REMINDER_DAYS.map(days => ({ date: addDaysIso(validUntil, -days), days })).filter(r => r.date >= today)
}

/** Małe litery bez znaków diakrytycznych (ł → l), także dla cyrylicy bez zmian. */
export function plainText(s: string): string {
  return s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '')
}

/** Rodzaj licencji z nazwy, wydawcy albo nazwy pliku (słowa kraju w LICENSE_WORDS.types). */
export function guessLicenseType(text: string, words: Record<LicenseType, string[]>): LicenseType {
  const p = plainText(text)
  for (const t of LICENSE_TYPES) if (t !== 'other' && words[t].some(w => p.includes(w))) return t
  return 'other'
}

/** Czy tekst (nazwa pliku, opis, dopisek) mówi o licencji / koncesji / zezwoleniu. */
export function mentionsLicense(text: string, keywords: string[]): boolean {
  const p = plainText(text)
  return keywords.some(w => p.includes(w))
}

const str = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null
  const t = v.trim().replace(/\s+/g, ' ')
  return t ? t.slice(0, max) : null
}

export type LicenseInputError = 'name' | 'dates' | 'order'

/** Dane z formularza: nazwa wymagana, daty RRRR-MM-DD albo puste, koniec nie przed początkiem. */
export function cleanLicenseInput(
  b: Record<string, unknown>,
):
  | { ok: true; value: Omit<LicenseData, 'name'> & { name: string; notes: string | null } }
  | { ok: false; error: LicenseInputError } {
  const name = str(b.name, 200)
  if (!name) return { ok: false, error: 'name' }
  const from = b.valid_from === '' || b.valid_from === null || b.valid_from === undefined ? null : b.valid_from
  const until = b.valid_until === '' || b.valid_until === null || b.valid_until === undefined ? null : b.valid_until
  if ((from !== null && !isIso(from)) || (until !== null && !isIso(until))) return { ok: false, error: 'dates' }
  if (from && until && until < from) return { ok: false, error: 'order' }
  return {
    ok: true,
    value: {
      name,
      type: isLicenseType(b.type) ? b.type : 'other',
      number: str(b.number, 100),
      issuer: str(b.issuer, 200),
      validFrom: from,
      validUntil: until,
      notes: str(b.notes, 1000),
    },
  }
}

/** Data jak w kraju wersji: 31.12.2026. */
export const dmy = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '')

/** Pola licencji z formularza „Dodaj licencję” wysłanego razem z plikiem (/api/documents/upload). */
export type LicenseManual = Partial<{
  name: string
  type: LicenseType
  number: string
  issuer: string
  validFrom: string
  validUntil: string
  notes: string
}>

export function licenseManualFromForm(fd: FormData): LicenseManual {
  const get = (k: string, max: number) => {
    const v = fd.get(k)
    return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined
  }
  const date = (k: string) => {
    const v = get(k, 10)
    return v && isIso(v) ? v : undefined
  }
  const type = get('licenseType', 20)
  return {
    name: get('licenseName', 200),
    type: isLicenseType(type) ? type : undefined,
    number: get('licenseNumber', 100),
    issuer: get('licenseIssuer', 200),
    validFrom: date('licenseValidFrom'),
    validUntil: date('licenseValidUntil'),
    notes: get('licenseNotes', 1000),
  }
}

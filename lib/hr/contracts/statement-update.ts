import type { ZusStatement } from '@/lib/hr/contracts/templates'

/**
 * Aktualizacja oświadczenia zleceniobiorcy do celów ZUS przez samą osobę (link bez konta).
 * Odpowiedzi przekładają się na pola kartoteki, z których liczą się rachunki i pliki do ZUS.
 * Zmiana czeka na zatwierdzenie – do tego czasu kartoteka (i rachunki) zostają po staremu.
 *
 * Plik importuje też komponent kliencki (components/hr/zus-statement-update.tsx), więc bez modułów Node
 * (np. 'crypto' – polyfill ~140 KiB w przeglądarce). Token linku: lib/hr/contracts/statement-token.ts.
 */

export const STATEMENT_LINK_DAYS = 90

/** Pola kartoteki zleceniobiorcy, które wynikają z oświadczenia. */
export type StatementField = 'student' | 'sickness_insurance' | 'other_title' | 'zus_pension_right' | 'zus_disability'
export type WorkerStatementValues = Partial<Record<StatementField, boolean | string | null>>
export interface StatementChange {
  field: StatementField
  before: boolean | string | null
  after: boolean | string | null
}

export const FIELD_LABELS: Record<StatementField, string> = {
  student: 'Uczeń lub student do 26 lat (bez składek ZUS i zdrowotnej)',
  sickness_insurance: 'Dobrowolne ubezpieczenie chorobowe',
  other_title: 'Inny tytuł do ubezpieczeń (z tej umowy tylko składka zdrowotna, zgłoszenie ZZA)',
  zus_pension_right: 'Prawo do emerytury lub renty',
  zus_disability: 'Stopień niepełnosprawności',
}

const PENSION_TO_DIGIT = { none: null, retirement: '1', disability: '2' } as const
const DISABILITY_TO_DIGIT = { none: null, light: '1', moderate: '2', severe: '3' } as const
const PENSION_TEXT: Record<string, string> = { '1': 'emerytura', '2': 'renta' }
const DISABILITY_TEXT: Record<string, string> = { '1': 'lekki', '2': 'umiarkowany', '3': 'znaczny' }

/** Wartość pola do pokazania („tak”, „nie”, „renta”, „brak”). */
export function fieldValueText(field: StatementField, v: boolean | string | null | undefined) {
  if (field === 'zus_pension_right') return (v && PENSION_TEXT[String(v)]) || 'brak'
  if (field === 'zus_disability') return (v && DISABILITY_TEXT[String(v)]) || 'brak'
  return v ? 'tak' : 'nie'
}

/** Brakujące odpowiedzi (osoba musi zaznaczyć wszystkie główne pytania). */
export function missingAnswers(s: ZusStatement): string[] {
  const out: string[] = []
  const need = (v: unknown, label: string) => {
    if (v === null || v === undefined) out.push(label)
  }
  need(s.other_employment, '1. Umowa o pracę')
  if (s.other_employment === 'yes') need(s.other_employment_min, '1. Wynagrodzenie co najmniej minimalne')
  need(s.other_civil, '2. Inna umowa zlecenia')
  if (s.other_civil === 'yes') need(s.other_civil_min, '2. Podstawa składek co najmniej minimalna')
  need(s.business, '3. Działalność gospodarcza')
  if (s.business === 'yes') need(s.business_base, '3. Od jakiej podstawy składki')
  need(s.student, '4. Uczeń lub student')
  need(s.pension, '5. Emerytura lub renta')
  need(s.disability, '6. Niepełnosprawność')
  need(s.unemployed, '7. Bezrobotny')
  need(s.parental, '8. Urlop wychowawczy lub macierzyński')
  need(s.sickness, '9. Dobrowolne chorobowe')
  return out
}

/**
 * Pola kartoteki wynikające z oświadczenia. „Inny tytuł” tylko w jasnych przypadkach: umowa o pracę albo
 * wcześniejsze zlecenie z co najmniej minimalnym wynagrodzeniem → tak; brak etatu, zlecenia i firmy → nie.
 * Działalność gospodarcza zostawia pole bez zmian (decyzja księgowej).
 */
export function statementToWorker(s: ZusStatement): WorkerStatementValues {
  const out: WorkerStatementValues = {}
  if (s.student === 'yes' || s.student === 'no') out.student = s.student === 'yes'
  if (s.sickness === 'yes' || s.sickness === 'no') out.sickness_insurance = s.sickness === 'yes'
  if (
    (s.other_employment === 'yes' && s.other_employment_min === 'yes') ||
    (s.other_civil === 'yes' && s.other_civil_min === 'yes')
  )
    out.other_title = true
  else if (s.other_employment === 'no' && s.other_civil === 'no' && s.business === 'no') out.other_title = false
  if (s.pension) out.zus_pension_right = PENSION_TO_DIGIT[s.pension]
  if (s.disability) out.zus_disability = DISABILITY_TO_DIGIT[s.disability]
  return out
}

const norm = (field: StatementField, v: unknown) => {
  if (field === 'zus_pension_right' || field === 'zus_disability')
    return typeof v === 'string' && /^[1-3]$/.test(v) ? v : null
  return !!v
}

/** Co zmieni się w kartotece po zatwierdzeniu (tylko pola o innej wartości). */
export function statementChanges(worker: WorkerStatementValues, s: ZusStatement): StatementChange[] {
  const target = statementToWorker(s)
  return (Object.keys(target) as StatementField[])
    .map(field => ({ field, before: norm(field, worker[field]), after: norm(field, target[field]) }))
    .filter(c => c.before !== c.after)
}

/** Wstępne odpowiedzi w formularzu dla osoby – z kartoteki (gdy nie składała jeszcze oświadczenia przez link). */
export function statementFromWorker(w: WorkerStatementValues): ZusStatement {
  const pension = w.zus_pension_right === '1' ? 'retirement' : w.zus_pension_right === '2' ? 'disability' : 'none'
  const disability =
    w.zus_disability === '1'
      ? 'light'
      : w.zus_disability === '2'
        ? 'moderate'
        : w.zus_disability === '3'
          ? 'severe'
          : 'none'
  return {
    mode: 'new',
    student: w.student ? 'yes' : 'no',
    sickness: w.sickness_insurance ? 'yes' : 'no',
    pension,
    disability,
    ...(w.other_title === false
      ? { other_employment: 'no' as const, other_civil: 'no' as const, business: 'no' as const }
      : {}),
  }
}

/** Krótki opis zmian do powiadomienia: „student: nie → tak; dobrowolne chorobowe: tak → nie”. */
export function changesSummary(changes: StatementChange[]) {
  if (!changes.length) return 'bez zmian w danych do płac'
  const short: Record<StatementField, string> = {
    student: 'student do 26 lat',
    sickness_insurance: 'dobrowolne chorobowe',
    other_title: 'inny tytuł do ubezpieczeń',
    zus_pension_right: 'emerytura/renta',
    zus_disability: 'niepełnosprawność',
  }
  return changes
    .map(c => `${short[c.field]}: ${fieldValueText(c.field, c.before)} → ${fieldValueText(c.field, c.after)}`)
    .join('; ')
}

export function statementRequestMessage(p: { company: string; worker: string; url: string; days: number }) {
  return `Dzień dobry ${p.worker},
${p.company} prosi o sprawdzenie i aktualizację Twojego oświadczenia do celów ZUS (inna praca, studia, emerytura, niepełnosprawność, dobrowolne chorobowe).
Gdy coś Ci się zmieni, otwórz ten sam link i zaznacz nowe odpowiedzi – firma zatwierdzi zmianę:
${p.url}
Link jest ważny ${p.days} dni.`
}

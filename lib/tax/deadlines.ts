/**
 * Kalendarz terminów podatkowych dla firm biura (Податковий кодекс України, stan 23.12.2026).
 * Termin w sobotę albo niedzielę przechodzi na poniedziałek (п. 49.20 ПКУ); w stanie wojennym święta nie są wolne.
 * Zapłata liczy się od ustawowego dnia deklaracji, nie od dnia przesuniętego z weekendu.
 * Bez importów serwerowych.
 *
 * - ПДВ: deklaracja do 20., zapłata do 30. następnego miesiąca; ПН z 1–15 dnia do 5., z 16–końca do 18.
 *   (п. 89 підрозд. 2 розд. XX, na czas stanu wojennego) – rejestracji nie przesuwamy z weekendu.
 * - ФОП 1–2 групи: ЄП i ВЗ do 20. bieżącego miesiąca, deklaracja roczna 60 dni po roku.
 * - ФОП 3 групи: deklaracja 40 dni po kwartale, ЄП i ВЗ 10 dni później.
 * - ФОП na загальній системі: zaliczki ПДФО i ВЗ do 20. po I–III kwartale, deklaracja przed 1 maja, dopłata do 11 maja.
 * - ЄСВ ФОП za siebie: do 20. po kwartale.
 * - Pracownicy: ЄСВ do 20. następnego miesiąca; розрахунок ПДФО/ВЗ/ЄСВ: юрособи co miesiąc do 20., ФОП od 2026 r. 40 dni po kwartale.
 * - Податок на прибуток: rok 60 dni + 10 na zapłatę; kwartalnie 40 dni + 10.
 */
import { addDays, nextWorkingDay } from '@/lib/country/ua/calendar'

export { nextWorkingDay }

/** W stanie wojennym święta nie są wolne – wolne są tylko weekendy. */
export function isWorkingDay(dateIso: string): boolean {
  const d = new Date(dateIso + 'T12:00:00Z').getUTCDay()
  return d !== 0 && d !== 6
}

/** Dzień, w którym mija `n` dni roboczych po dacie (bez niej samej). */
export function addWorkingDays(dateIso: string, n: number): string {
  let d = dateIso
  for (let left = n; left > 0;) {
    d = addDays(d, 1)
    if (isWorkingDay(d)) left--
  }
  return d
}

/** „Najbliższe” na ekranach biura: 5 dni roboczych. Kafelek, lista „Dziś” i obciążenie zespołu mają ten sam zakres. */
export const DUE_WORKING_DAYS = 5
export const dueWindowEnd = (today: string): string => addWorkingDays(today, DUE_WORKING_DAYS)

export interface DeadlineProfile {
  id: string
  name: string
  legal_form: string | null
  tax_form: string | null
  /** Stawka єдиного податку (3 albo 5 = 3 група) */
  ryczalt_rate?: number | string | null
  vat_payer: boolean
  hasEmployees: boolean
  /** Податок на прибуток kwartalnie (dochód ponad 40 mln грн) */
  citQuarterly: boolean
}

export interface Deadline {
  date: string
  nominal: string
  companyId: string
  company: string
  code: string
  label: string
  period: string
  kind: 'vat' | 'pit' | 'cit' | 'zus' | 'payer' | 'annual' | 'report'
}

const pad = (n: number) => String(n).padStart(2, '0')
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
const isFop = (p: DeadlineProfile) =>
  p.legal_form ? p.legal_form === 'jdg' : !['cit_19', 'cit_9', 'estonski_cit'].includes(p.tax_form ?? '')

/** Grupa єдиного податку: 3 = pewna (płatnik ПДВ albo stawka 3/5%), null = nie wiadomo, 0 = загальна система. */
function singleTaxGroup(p: DeadlineProfile): 3 | 0 | null {
  if (p.tax_form === 'skala' || p.tax_form === 'liniowy') return 0
  const rate = Number(p.ryczalt_rate)
  return p.vat_payer || rate === 3 || rate === 5 ? 3 : null
}

/** Terminy dla jednej firmy w przedziale dat [from, to] (włącznie). */
export function deadlinesFor(p: DeadlineProfile, from: string, to: string): Deadline[] {
  const out: Deadline[] = []
  const push = (nominal: string, code: string, label: string, period: string, kind: Deadline['kind'], shift = true) => {
    const date = shift ? nextWorkingDay(nominal) : nominal
    if (date >= from && date <= to)
      out.push({ date, nominal, companyId: p.id, company: p.name, code, label, period, kind })
  }
  const fop = isFop(p)
  // Forma nieustawiona: pokazujemy tylko to, co dotyczy każdego ФОП (ЄСВ, ПДВ, pracownicy)
  const group =
    fop && (p.tax_form === 'ryczalt' || p.tax_form === 'skala' || p.tax_form === 'liniowy')
      ? singleTaxGroup(p)
      : undefined
  const maybe = group === null
  const y1 = Number(to.slice(0, 4))
  for (let y = Number(from.slice(0, 4)) - 1; y <= y1; y++) {
    for (let m = 1; m <= 12; m++) {
      const next = `${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}`
      const per = `${pad(m)}/${y}`
      if (p.vat_payer) {
        push(`${next}-05`, 'ПН', 'Реєстрація податкових накладних за 1–15 число', per, 'vat', false)
        push(`${next}-18`, 'ПН', 'Реєстрація податкових накладних за 16–кінець місяця', per, 'vat', false)
        push(`${next}-20`, 'ПДВ', 'Декларація з ПДВ', per, 'vat')
        push(addDays(`${next}-20`, 10), 'ПДВ', 'Сплата ПДВ', per, 'vat')
      }
      if (maybe) push(`${y}-${pad(m)}-20`, 'ЄП', 'Єдиний податок і військовий збір (якщо 1–2 група)', per, 'pit')
      if (p.hasEmployees) {
        push(`${next}-20`, 'ЄСВ', 'ЄСВ із зарплати (ПДФО і військовий збір – у день виплати)', per, 'zus')
        if (!fop || y < 2026)
          push(`${next}-20`, 'Розрахунок', 'Податковий розрахунок ПДФО, ВЗ і ЄСВ за працівників', per, 'payer')
      }
      if (m % 3 !== 0) continue
      // po kwartale
      const q = m / 3
      const qPer = `${q} кв. ${y}`
      const end = lastDay(y, m)
      if (fop) push(`${next}-20`, 'ЄСВ', 'ЄСВ за себе', qPer, 'zus')
      if (fop && p.hasEmployees && y >= 2026)
        push(addDays(end, 40), 'Розрахунок', 'Податковий розрахунок ПДФО, ВЗ і ЄСВ за працівників', qPer, 'payer')
      if (group === 3 || maybe) {
        const note = maybe ? ' (якщо 3 група)' : ''
        push(addDays(end, 40), 'ЄП', `Декларація єдиного податку${note}`, qPer, 'pit')
        push(addDays(end, 50), 'ЄП', `Сплата єдиного податку і військового збору${note}`, qPer, 'pit')
      }
      if (group === 0 && q < 4) push(`${next}-20`, 'ПДФО', 'Авансовий платіж ПДФО і військового збору', qPer, 'pit')
      if (!fop && p.citQuarterly && q < 4) {
        push(addDays(end, 40), 'Прибуток', 'Декларація з податку на прибуток і фінансова звітність', qPer, 'cit')
        push(addDays(end, 50), 'Прибуток', 'Сплата податку на прибуток', qPer, 'cit')
      }
    }
    // roczne – za rok y
    const end = `${y}-12-31`
    if (maybe) push(addDays(end, 60), 'ЄП', 'Річна декларація єдиного податку (якщо 1–2 група)', String(y), 'annual')
    if (group === 0) {
      push(`${y + 1}-04-30`, 'ПДФО', 'Річна декларація про майновий стан і доходи', String(y), 'annual')
      push(`${y + 1}-05-11`, 'ПДФО', 'Сплата ПДФО і військового збору за декларацією', String(y), 'annual')
    }
    if (!fop) {
      push(
        addDays(end, 60),
        'Прибуток',
        'Річна декларація з податку на прибуток і фінансова звітність',
        String(y),
        'annual',
      )
      push(addDays(end, 70), 'Прибуток', 'Сплата податку на прибуток за рік', String(y), 'cit')
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.company.localeCompare(b.company, 'uk'))
}

/** Plik iCalendar (.ics) z terminami — do zaimportowania w Google/Outlook. */
export function deadlinesIcs(items: Deadline[]): string {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
  const escIcs = (s: string) => s.replace(/[\;,]/g, m => `\\${m}`).replace(/\n/g, '\\n')
  const ev = items.map(d => {
    const day = d.date.replace(/-/g, '')
    const next = addDays(d.date, 1).replace(/-/g, '')
    return [
      'BEGIN:VEVENT',
      `UID:${d.companyId}-${d.nominal}-${encodeURIComponent(d.code)}-${d.period.replace(/\D/g, '')}@misk.work`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day}`,
      `DTEND;VALUE=DATE:${next}`,
      `SUMMARY:${escIcs(`${d.code}: ${d.company}`)}`,
      `DESCRIPTION:${escIcs(`${d.label} – період ${d.period}`)}`,
      'END:VEVENT',
    ].join('\r\n')
  })
  return (
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//MiSK//Terminy//UK',
      'CALSCALE:GREGORIAN',
      ...ev,
      'END:VCALENDAR',
    ].join('\r\n') + '\r\n'
  )
}

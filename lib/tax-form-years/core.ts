import { APP_TIME_ZONE } from '@/lib/country'
import type { AccountingRecords, CompanyTaxForm } from '@/lib/tax-forms'

/**
 * Forma opodatkowania w latach: wpis obowiązuje OD roku `year` do następnego wpisu.
 * Funkcje czyste (bez bazy) – używa ich księga, ekran ustawień i testy.
 */
export interface TaxFormYear {
  year: number
  tax_form: CompanyTaxForm
  accounting_records: AccountingRecords | null
  ryczalt_rate: number | null
  note?: string | null
  created_at?: string | null
}

export type TaxFormValueLite = Pick<TaxFormYear, 'tax_form' | 'accounting_records' | 'ryczalt_rate'>

/** Wpis obowiązujący w danym roku. Rok przed pierwszym wpisem: pierwszy wpis (najstarsza znana forma). */
export function formForYear(rows: TaxFormYear[], year: number): TaxFormYear | null {
  if (!rows.length) return null
  const sorted = [...rows].sort((a, b) => a.year - b.year)
  let hit: TaxFormYear | null = null
  for (const r of sorted) if (r.year <= year) hit = r
  return hit ?? sorted[0]
}

export function sameForm(a: TaxFormValueLite | null | undefined, b: TaxFormValueLite | null | undefined): boolean {
  if (!a || !b) return false
  return (
    a.tax_form === b.tax_form &&
    (a.accounting_records ?? null) === (b.accounting_records ?? null) &&
    Number(a.ryczalt_rate ?? 0) === Number(b.ryczalt_rate ?? 0)
  )
}

/** Rok kalendarzowy w Polsce (zmiana roku o północy czasu polskiego). */
export function currentYearPl(now = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-CA', { timeZone: APP_TIME_ZONE, year: 'numeric' }).format(now))
}

/**
 * Jakie wpisy zapisać po zmianie formy w danych firmy:
 * - nowa forma od bieżącego roku,
 * - poprzednia forma na poprzedni rok, gdy historii jeszcze nie ma, a firma była w programie przed tym rokiem
 *   (żeby zmiana nie przepisała wstecz zeszłorocznej księgi i PIT).
 */
export function entriesAfterChange(opts: {
  before: TaxFormValueLite | null
  after: TaxFormValueLite
  history: TaxFormYear[]
  year: number
  companyCreatedYear: number | null
}): TaxFormYear[] {
  const { before, after, history, year } = opts
  if (after.tax_form === 'not_set') return []
  const effectiveNow = formForYear(history, year)
  if (sameForm(effectiveNow ?? before, after) && history.length) return []
  const out: TaxFormYear[] = []
  const hadBefore = before && before.tax_form !== 'not_set' && !sameForm(before, after)
  if (
    hadBefore &&
    !history.some(h => h.year < year) &&
    opts.companyCreatedYear != null &&
    opts.companyCreatedYear < year
  ) {
    out.push({ ...before!, year: year - 1, note: 'Forma sprzed zmiany (zapisana automatycznie)' })
  }
  out.push({ ...after, year, note: 'Zmiana w danych firmy' })
  return out
}

/** Termin zgłoszenia zmiany formy w urzędzie skarbowym (podpowiedź na ekranie). */
export function changeDeadlineHint(taxForm: CompanyTaxForm, year: number): string | null {
  switch (taxForm) {
    case 'skala':
    case 'liniowy':
    case 'ryczalt':
      return `Wybór formy na ${year} r. zgłasza się w CEIDG (JDG) albo w urzędzie skarbowym do 20 lutego ${year} r. (przy pierwszym przychodzie w roku – do 20. dnia następnego miesiąca, najpóźniej do końca roku).`
    case 'estonski_cit':
      return `Zawiadomienie ZAW-RD o estońskim CIT od ${year} r. składa się do końca pierwszego miesiąca roku podatkowego.`
    case 'cit_9':
      return 'CIT 9% przysługuje małemu podatnikowi (przychody do 2 mln euro) – sprawdź limit z poprzedniego roku.'
    case 'karta_podatkowa':
      return 'Karta podatkowa jest dostępna tylko dla firm, które już ją miały (kontynuacja).'
    default:
      return null
  }
}

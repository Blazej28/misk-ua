import { revenueDay } from '@/lib/closing/tax-dates'
import { isCorrectionKind } from '@/lib/invoicing/kinds'

/**
 * Data uzyskania przychodu podatkowego dla ryczałtu od 2027 r. (chronologia decyduje o stawce nadwyżki ponad próg).
 * Reguła RYCZ-DATA-PRZYCHODU-DG: art. 6 ust. 1, 1e i 1g ustawy o ryczałcie w zw. z art. 14 ust. 1c, 1e, 1i, 1m
 * i art. 14c ustawy o PIT. Nigdy data wprowadzenia dokumentu do systemu.
 */

export interface SaleDateInput {
  kind: string | null
  issue_date: string
  sale_date: string | null
  paid_at: string | null
  payment_status: string | null
  corrected_issue_date?: string | null
  correction_reason?: string | null
}

export interface RevenueDate {
  date: string
  /** skąd data (do pokazania przy zapisie) */
  note: string | null
  /** metoda kasowa, a faktura bez zapłaty – przychód jeszcze nie powstał */
  unpaidCash: boolean
}

const minDate = (...d: (string | null | undefined)[]) => d.filter((x): x is string => !!x).sort()[0]

/** Skąd data przychodu przy korekcie (do pokazania przy zapisie). */
export const correctionDateNote = (date: string, issueDate: string, manual: boolean) =>
  manual
    ? 'data ustawiona ręcznie'
    : date < issueDate
      ? 'korekta błędu w dacie pierwotnego przychodu'
      : 'korekta w okresie faktury korygującej; korektę błędu przenieś na datę pierwotnego przychodu'

/** Data przychodu z faktury sprzedaży. */
export function saleRevenueDate(s: SaleDateInput, o: { cashMethod: boolean }): RevenueDate {
  const performed = s.sale_date || s.issue_date
  const paid = s.payment_status === 'paid' && s.paid_at ? s.paid_at : null
  // korekta: w okresie faktury korygującej, a korekta błędu w dacie pierwotnego przychodu (art. 14 ust. 1m) –
  // także przy metodzie kasowej (korekta nie ma zapłaty)
  if (isCorrectionKind(s.kind)) {
    const date = revenueDay(s)
    return { date, note: correctionDateNote(date, s.issue_date, false), unpaidCash: false }
  }
  if (o.cashMethod) {
    if (paid) return { date: paid, note: 'metoda kasowa: dzień zapłaty (art. 14c ustawy o PIT)', unpaidCash: false }
    return {
      date: minDate(performed, s.issue_date)!,
      note: 'metoda kasowa: faktura bez zapłaty – przychód powstanie w dniu zapłaty',
      unpaidCash: true,
    }
  }
  // zapłata przed wykonaniem w kolejnym okresie to zaliczka (art. 14 ust. 3 pkt 1 – nie przychód); zapłata po wykonaniu
  // albo w tym samym miesiącu co wykonanie – „nie później niż dzień uregulowania należności” (art. 14 ust. 1c pkt 2)
  const paidAfter = paid && (paid >= performed || paid.slice(0, 7) === performed.slice(0, 7)) ? paid : null
  const date = minDate(performed, s.issue_date, paidAfter)!
  const note =
    paidAfter && date === paidAfter && date < minDate(performed, s.issue_date)!
      ? 'dzień zapłaty, wcześniejszy niż faktura (art. 14 ust. 1c pkt 2)'
      : null
  return { date, note, unpaidCash: false }
}

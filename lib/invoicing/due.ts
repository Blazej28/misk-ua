import { round2 } from '@/lib/utils'

/** Kwoty faktury sprzedaży potrzebne do policzenia, ile zostało do zapłaty (wiersz z aplikacji, KSeF albo archiwum). */
export interface DueAmounts {
  gross_total?: unknown
  gross_amount?: unknown
  /** Suma wystawionych korekt na minus (≤ 0), liczona w bazie; archiwum jej nie ma */
  corrections_total?: unknown
  paid_amount?: unknown
}

const num = (v: unknown) => Number(v ?? 0) || 0

/** Brutto po korektach na minus: tyle klient ma zapłacić razem. */
export const grossDue = (r: DueAmounts) => round2(num(r.gross_total ?? r.gross_amount) + num(r.corrections_total))

/** Pozostało do zapłaty; poniżej zera, gdy klient zapłacił więcej (np. korekta po zapłacie). */
export const leftToPay = (r: DueAmounts) => round2(grossDue(r) - num(r.paid_amount))

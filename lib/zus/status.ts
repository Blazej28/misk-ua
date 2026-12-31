/**
 * ZUS klientów biura: termin płatności wg formy prawnej, stan miesiąca (deklaracja, klient, zapłata)
 * i saldo z ostatniego wydruku „stanu rozliczeń” z eZUS. Czyste funkcje, bez bazy (testy: tests/zus-status.test.ts).
 *
 * ZUS nie udostępnia programom stanu konta płatnika – saldo pochodzi z wydruku z eZUS, który księgowa
 * (pełnomocnik z PEL) wgrywa raz w miesiącu, albo z ręcznego wpisu.
 */

/** Płatnicy z osobowością prawną płacą do 15., pozostali (JDG, spółki osobowe i cywilne) do 20. dnia następnego miesiąca. */
const LEGAL_PERSONS = new Set(['spolka_zoo', 'spolka_akcyjna', 'prosta_spolka_akcyjna'])

export function zusDueDay(legalForm: string | null | undefined): 15 | 20 {
  return LEGAL_PERSONS.has(legalForm ?? '') ? 15 : 20
}

export type PelStatus = 'yes' | 'no' | 'pending'
export const PEL_LABEL: Record<PelStatus, string> = { yes: 'PEL złożone', pending: 'PEL w toku', no: 'Brak PEL' }
export const isPelStatus = (v: unknown): v is PelStatus => v === 'yes' || v === 'no' || v === 'pending'

export interface ZusObligation {
  amount: number
  paid_amount: number | null
  due_date: string | null
  sent_at: string | null
  status?: string | null
  client_paid_at?: string | null
}

/**
 * Stan ZUS za miesiąc:
 *  none – brak kwoty ZUS w „Składki i podatki klientów”,
 *  to_declare – kwota jest, deklaracja nie oznaczona jako wysłana do ZUS,
 *  to_client – deklaracja wysłana, kwota nie przekazana klientowi,
 *  waiting – czeka na zapłatę przed terminem,
 *  client_paid – klient potwierdził zapłatę, brak przelewu na wyciągu,
 *  overdue – po terminie i niezapłacone,
 *  paid – zapłacone.
 */
export type ZusMonthState = 'none' | 'to_declare' | 'to_client' | 'waiting' | 'client_paid' | 'overdue' | 'paid'

export const ZUS_STATE_LABEL: Record<ZusMonthState, string> = {
  none: 'brak kwoty',
  to_declare: 'DRA do wysłania',
  to_client: 'do przekazania klientowi',
  waiting: 'czeka na zapłatę',
  client_paid: 'klient zapłacił',
  overdue: 'po terminie',
  paid: 'zapłacone',
}

const left = (o: ZusObligation) => Math.round((Number(o.amount) - Number(o.paid_amount || 0)) * 100) / 100
const settled = (o: ZusObligation) => o.status === 'paid' || left(o) <= 0.005

export function zusMonthState(rows: ZusObligation[], declared: boolean, today: string): ZusMonthState {
  if (!rows.length) return declared ? 'to_client' : 'none'
  if (rows.every(settled)) return 'paid'
  if (rows.some(r => r.due_date && r.due_date < today && !settled(r) && !r.client_paid_at)) return 'overdue'
  if (!declared) return 'to_declare'
  if (rows.some(r => !r.sent_at)) return 'to_client'
  if (rows.every(r => settled(r) || r.client_paid_at)) return 'client_paid'
  return 'waiting'
}

export interface ZusBalance {
  as_of: string
  arrears: number
  overpayment: number
}

/** Saldo do pokazania: zaległość, nadpłata albo „rozliczone”; stary odczyt (ponad 45 dni) oznaczony do odświeżenia. */
export function balanceSummary(
  b: ZusBalance | null | undefined,
  today: string,
): { kind: 'none' | 'arrears' | 'overpayment' | 'clear'; amount: number; stale: boolean } {
  if (!b) return { kind: 'none', amount: 0, stale: true }
  const days = Math.round((Date.parse(today + 'T12:00:00Z') - Date.parse(b.as_of + 'T12:00:00Z')) / 86_400_000)
  const stale = days > 45
  if (Number(b.arrears) > 0.005) return { kind: 'arrears', amount: Number(b.arrears), stale }
  if (Number(b.overpayment) > 0.005) return { kind: 'overpayment', amount: Number(b.overpayment), stale }
  return { kind: 'clear', amount: 0, stale }
}

/** Kwota z odczytu AI albo formularza: liczba ≥ 0 z dwoma miejscami, polski zapis z przecinkiem i spacjami. */
export function parseAmount(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n =
    typeof v === 'number'
      ? v
      : Number(
          String(v)
            .replace(/[\s ]/g, '')
            .replace(/zł|pln/gi, '')
            .replace(',', '.'),
        )
  if (!Number.isFinite(n)) return null
  return Math.round(Math.abs(n) * 100) / 100
}

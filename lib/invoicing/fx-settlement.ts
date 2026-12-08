/**
 * Rozliczenie walutowe faktury sprzedaży: różnice kursowe zrealizowane przy wpłatach.
 * Przychód z faktury przeliczony kursem z faktury; wpłata – kursem z dnia poprzedzającego zapłatę
 * (PL: art. 15a ustawy o CIT / art. 24c ustawy o PIT – kurs średni NBP z ostatniego dnia roboczego przed dniem zapłaty;
 *  SK: kurz ECB/NBS ku dňu úhrady; UA: курс НБУ на дату оплати).
 * Dodatnia różnica (wpłata warta więcej niż należność) = przychód, ujemna = koszt.
 * Plik bez zależności serwerowych, identyczny w PL, SK i UA.
 */

export interface FxPayment {
  id?: string
  amount: number
  payment_date: string
  exchange_rate?: number | null
  exchange_rate_date?: string | null
  exchange_rate_table?: string | null
}

export interface FxRow extends FxPayment {
  /** Wpłata w walucie krajowej po kursie z dnia zapłaty */
  home_amount: number | null
  /** Ta sama kwota po kursie z faktury */
  invoice_home_amount: number
  /** Różnica kursowa (dodatnia = przychód, ujemna = koszt); null, gdy brak kursu wpłaty */
  diff: number | null
}

export interface FxSummary {
  rows: FxRow[]
  /** Suma różnic (tylko wpłaty z kursem) */
  total: number
  positive: number
  negative: number
  /** Wpłaty bez kursu (np. brak kursu w banku centralnym) */
  missing: number
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function fxSettlement(invoiceRate: number | null | undefined, payments: FxPayment[]): FxSummary {
  const inv = Number(invoiceRate) || 0
  let positive = 0
  let negative = 0
  let missing = 0
  const rows = payments.map(p => {
    const invoiceHome = r2(p.amount * inv)
    const rate = Number(p.exchange_rate) || 0
    if (!rate || !inv) {
      missing++
      return { ...p, home_amount: null, invoice_home_amount: invoiceHome, diff: null }
    }
    const home = r2(p.amount * rate)
    const diff = r2(home - invoiceHome)
    if (diff > 0) positive = r2(positive + diff)
    else if (diff < 0) negative = r2(negative + diff)
    return { ...p, home_amount: home, invoice_home_amount: invoiceHome, diff }
  })
  return { rows, total: r2(positive + negative), positive, negative, missing }
}

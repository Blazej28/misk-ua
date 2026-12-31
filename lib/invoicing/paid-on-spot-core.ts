/**
 * Faktury i paragony zapłacone „na miejscu” (gotówką, kartą, BLIK-iem) — część bez bazy danych.
 *
 * Zasada:
 *  - dokument mówi „zapłacono” i podaje gotówkę / kartę / płatność mobilną → oznaczamy jako zapłacony
 *    (sposób + data zapłaty),
 *  - karta / BLIK: szukamy wydatku na wyciągu firmy. Brak, choć wyciąg obejmuje ten dzień →
 *    „do zwrotu” (prawdopodobnie zapłacono z prywatnych środków i trzeba je oddać płacącemu).
 *    Brak wyciągu za ten okres → „no_statement”, sprawdzamy ponownie po wczytaniu wyciągu.
 */

export type SpotMethod = 'cash' | 'card' | 'mobile'
export type RefundStatus = 'to_refund' | 'no_statement' | 'refunded'

export const SPOT_METHOD_LABEL: Record<SpotMethod, string> = {
  cash: 'gotówka',
  card: 'karta',
  mobile: 'BLIK / mobilna',
}

export const REFUND_NOTE =
  'Zapłacono kartą, a na wyciągu firmy nie ma tej kwoty. Prawdopodobnie zapłacono z prywatnych środków – do zwrotu płacącemu.'
export const NO_STATEMENT_NOTE =
  'Zapłacono kartą. Brak wczytanego wyciągu za ten dzień – sprawdzimy po wczytaniu wyciągu.'

export interface SpotPayment {
  method: SpotMethod
  /** Data zapłaty YYYY-MM-DD */
  date: string | null
}

const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<(?:[\\w-]+:)?${name}>([^<]*)</(?:[\\w-]+:)?${name}>`))
  return m ? m[1].trim() : null
}

/** Sposób zapłaty z opisu (OpisPlatnosci, odczyt AI): gotówka / karta / BLIK. */
export function methodFromText(s: string | null | undefined): SpotMethod | null {
  if (!s) return null
  const t = s.toLowerCase()
  if (/got[oó]w/.test(t)) return 'cash'
  if (/\bkart|terminal|visa|mastercard/.test(t)) return 'card'
  if (/\bblik\b|mobiln/.test(t)) return 'mobile'
  return null
}

/**
 * Faktura FA (XML z KSeF) zapłacona gotówką / kartą / BLIK-iem: wymaga <Zaplacono>1</Zaplacono>
 * i sposobu 1 (gotówka), 2 (karta) albo 7 (płatność mobilna); bez kodu — sposób z <OpisPlatnosci>.
 * Przelew, kredyt, płatność częściowa → null (to rozlicza dopasowanie wyciągu).
 */
export function spotPaymentFromXml(xml: string | null | undefined, issueDate?: string | null): SpotPayment | null {
  if (!xml) return null
  if (tag(xml, 'Zaplacono') !== '1') return null
  const code = tag(xml, 'FormaPlatnosci')
  const method: SpotMethod | null =
    code === '1'
      ? 'cash'
      : code === '2'
        ? 'card'
        : code === '7'
          ? 'mobile'
          : code
            ? null
            : methodFromText(tag(xml, 'OpisPlatnosci'))
  if (!method) return null
  const d = tag(xml, 'DataZaplaty')
  return { method, date: d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : (issueDate ?? null) }
}

/**
 * Faktura zapłacona, ale nie gotówką / kartą / BLIK-iem (np. „Zapłacono”, przelew albo płatność internetowa bez kodu):
 * data zapłaty do sprawdzenia, czy wydatek jest na koncie firmy. Bon, czek i kredyt → null.
 */
export function otherPaidDate(xml: string | null | undefined, issueDate?: string | null): string | null {
  if (!xml || tag(xml, 'Zaplacono') !== '1' || spotPaymentFromXml(xml, issueDate)) return null
  const code = tag(xml, 'FormaPlatnosci')
  if (code && code !== '6') return null
  const d = tag(xml, 'DataZaplaty')
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : (issueDate ?? null)
}

export const addDays = (iso: string, n: number) =>
  new Date(Date.parse(iso + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)

/** Okno szukania wydatku kartą na wyciągu: od dnia przed zapłatą do 7 dni po (księgowanie z opóźnieniem). */
export const cardWindow = (date: string) => ({ from: addDays(date, -1), to: addDays(date, 7) })

/** Czy wczytane wyciągi obejmują dzień zapłaty (z zapasem na księgowanie karty). */
export function statementCovers(range: { min: string | null; max: string | null }, date: string) {
  return !!range.min && !!range.max && range.min <= date && range.max >= addDays(date, 3)
}

export interface TxLike {
  id: string
  booking_date: string
  amount: number
  matched_amount: number | null
  status: string
}

export const txFree = (t: TxLike) => Math.abs(Number(t.amount)) - Number(t.matched_amount ?? 0)

/**
 * Wydatek z wyciągu na tę kwotę (najpierw wolny, potem najbliżej daty zapłaty). Zwraca też wydatek
 * już powiązany z czymś innym (np. z paragonem tego samego zakupu) — wtedy płatność jest na wyciągu,
 * tylko nie wiążemy jej drugi raz.
 */
export function pickCardTx<T extends TxLike>(txs: T[], gross: number, date: string): T | null {
  const ok = txs.filter(
    t => t.status !== 'ignored' && Number(t.amount) < 0 && Math.abs(Math.abs(Number(t.amount)) - gross) <= 0.01,
  )
  const dist = (t: T) => Math.abs(Date.parse(t.booking_date) - Date.parse(date))
  ok.sort((a, b) => Number(txFree(b) >= gross - 0.01) - Number(txFree(a) >= gross - 0.01) || dist(a) - dist(b))
  return ok[0] ?? null
}

/** Jest wydatek w złotych na tę kwotę, jeszcze z niczym nierozliczony. */
export function freeDebit<T extends TxLike & { currency?: string | null }>(txs: T[], gross: number, date: string) {
  const tx = pickCardTx(
    txs.filter(t => (t.currency || 'UAH') === 'UAH'),
    gross,
    date,
  )
  return !!tx && txFree(tx) >= gross - 0.01
}

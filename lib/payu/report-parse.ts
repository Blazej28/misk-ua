/**
 * Raport transakcji PayU (panel PayU → Raporty, format CSV; ten sam plik PayU wysyła przez API).
 * Kolumny wg dokumentacji PayU „Reports” (developers.payu.com/europe/docs/reporting/statements/):
 * Date, Time, Trans ID, Amount, Currency, Type of operation, Order ID, Single Platform Order ID, Session ID,
 * Description, Description2, Payment type, Name and surname, E-mail, Phone, Street, City, Postal code,
 * Commission, Commission currency, POS ID, Payout public id… Panel w innym języku podaje nazwy po polsku,
 * czesku albo słowacku – dlatego szukamy kolumn po wielu nazwach (bez wielkości liter i znaków diakrytycznych).
 *
 * Typ operacji: t = wpłata (transakcja), c = zwrot do kupującego, w = wypłata na rachunek firmy,
 * r / cr / rf = prowizja PayU, pozostałe (wc, rc, bc, nt, or, orc) – inne.
 */

import { normHeader, type Cell } from '@/lib/import/tabular'
import { clean, parseAmount, parseDate } from '@/lib/import/text'

export type PayuKind = 'payment' | 'refund' | 'payout' | 'commission' | 'other'

export interface PayuOpInput {
  dedupeKey: string
  kind: PayuKind
  opType: string | null
  date: string
  time: string | null
  amount: number
  currency: string
  commission: number | null
  commissionCurrency: string | null
  transId: string | null
  orderId: string | null
  payuOrderId: string | null
  sessionId: string | null
  description: string | null
  description2: string | null
  paymentType: string | null
  buyerName: string | null
  buyerEmail: string | null
  buyerPhone: string | null
  buyerAddress: string | null
  payoutId: string | null
  posId: string | null
}

export interface PayuParseResult {
  ops: PayuOpInput[]
  skipped: number
}

type Field =
  | 'date'
  | 'time'
  | 'transId'
  | 'amount'
  | 'currency'
  | 'opType'
  | 'orderId'
  | 'payuOrderId'
  | 'sessionId'
  | 'description'
  | 'description2'
  | 'paymentType'
  | 'name'
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'street'
  | 'city'
  | 'postCode'
  | 'commission'
  | 'commissionCurrency'
  | 'posId'
  | 'payoutId'
  | 'payoutExtId'
  | 'opAmount'
  | 'opCurrency'

/** Nazwy kolumn (po normHeader) – EN (dokumentacja), Classic API, PL, CZ, SK. */
const ALIASES: Record<Field, string[]> = {
  date: [
    'date',
    'transrecv',
    'localreceiptdatetime',
    'data',
    'dataoperacji',
    'datatransakcji',
    'datum',
    'datumoperace',
    'datumoperacie',
  ],
  time: ['time', 'czas', 'godzina', 'cas'],
  transId: ['transid', 'paymentid', 'idtransakcji', 'identyfikatortransakcji', 'idtransakce', 'idtransakcie'],
  amount: ['amount', 'kwota', 'castka', 'suma', 'ciastka'],
  currency: ['currency', 'currencycode', 'waluta', 'mena'],
  opType: ['typeofoperation', 'operationtype', 'typoperacji', 'rodzajoperacji', 'typoperace', 'typoperacie'],
  orderId: ['orderid', 'extorderid', 'idzamowienia', 'numerzamowienia', 'idobjednavky', 'cisloobjednavky'],
  payuOrderId: ['singleplatformorderid', 'idzamowieniapayu', 'payuorderid'],
  sessionId: ['sessionid', 'idsesji', 'idsession', 'idrelace'],
  description: ['description', 'desc', 'opis', 'popis'],
  description2: [
    'description2accountnumber',
    'description2',
    'desc2',
    'additionaldescription',
    'opis2',
    'opis2numerkonta',
    'popis2',
  ],
  paymentType: [
    'paymenttype',
    'transpaytype',
    'paymethod',
    'typplatnosci',
    'metodaplatnosci',
    'typplatby',
    'zpusobplatby',
    'sposobplatby',
  ],
  name: ['nameandsurname', 'imieinazwisko', 'nazwiskoiimie', 'platnik', 'jmenoaprijmeni', 'menoapriezvisko'],
  firstName: ['firstname', 'imie', 'jmeno', 'meno'],
  lastName: ['lastname', 'nazwisko', 'prijmeni', 'priezvisko'],
  email: ['email', 'adresemail'],
  phone: ['phone', 'telefon'],
  street: ['street', 'ulica', 'ulice', 'adres'],
  city: ['city', 'miasto', 'miejscowosc', 'mesto'],
  postCode: ['postalcode', 'postcode', 'kodpocztowy', 'psc'],
  commission: ['commission', 'prowizja', 'provize', 'provizia'],
  commissionCurrency: ['commissioncurrency', 'walutaprowizji', 'menaprovize', 'menaprovizie'],
  posId: ['posid', 'merchantposid', 'idpos', 'idpunktuplatnosci'],
  payoutId: ['payoutpublicid', 'payoutid', 'idwyplaty', 'identyfikatorwyplaty', 'publicznyidwyplaty', 'idvyplaty'],
  payoutExtId: ['payoutexternalid', 'extpayoutid', 'zewnetrznyidwyplaty'],
  opAmount: ['operationamount', 'kwotaoperacji', 'castkaoperace', 'sumaoperacie'],
  opCurrency: ['operationcurrency', 'walutaoperacji', 'menaoperace', 'menaoperacie'],
}

const LOOKUP = new Map<string, Field>()
for (const [field, names] of Object.entries(ALIASES) as [Field, string[]][])
  for (const n of names) if (!LOOKUP.has(n)) LOOKUP.set(n, field)

/** Kod / nazwa typu operacji → rodzaj. */
export function kindOf(opType: string | null, amount: number): PayuKind {
  const t = normHeader(opType ?? '')
  if (
    ['t', 'transakcja', 'transaction', 'platnosc', 'wplata', 'platba', 'purchase', 'zakup'].includes(t) ||
    t.startsWith('transakc') ||
    t.startsWith('wplat')
  )
    return 'payment'
  if (['c', 'zwrot', 'refund', 'vraceni', 'vratenie'].includes(t) || t.startsWith('zwrot') || t.startsWith('refund'))
    return 'refund'
  if (
    ['w', 'wyplata', 'payout', 'withdrawal', 'vyplata', 'vyber'].includes(t) ||
    t.startsWith('wyplat') ||
    t.startsWith('withdraw') ||
    t.startsWith('payout')
  )
    return 'payout'
  if (
    ['r', 'cr', 'rf', 'prowizja', 'commission', 'provize', 'provizia'].includes(t) ||
    t.startsWith('prowiz') ||
    t.startsWith('commission')
  )
    return 'commission'
  if (!t) return amount > 0 ? 'payment' : 'other'
  return 'other'
}

function mapHeader(row: Cell[]): Partial<Record<Field, number>> | null {
  const m: Partial<Record<Field, number>> = {}
  row.forEach((c, i) => {
    const f = LOOKUP.get(normHeader(c))
    if (f && m[f] === undefined) m[f] = i
  })
  return m.date !== undefined &&
    m.amount !== undefined &&
    (m.transId !== undefined || m.orderId !== undefined || m.opType !== undefined)
    ? m
    : null
}

const str = (v: Cell) => clean(v instanceof Date ? v.toISOString() : v, 300)

/** Prosty, stały odcisk (FNV-1a), gdy w wierszu nie ma Trans ID – chroni przed dublami przy ponownym wgraniu. */
function fingerprint(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16)
}

/** Odczyt tabeli raportu PayU (wiersze z CSV albo Excela). */
export function parsePayuReport(rows: Cell[][]): PayuParseResult {
  let header: Partial<Record<Field, number>> | null = null
  let start = 0
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    header = mapHeader(rows[i] ?? [])
    if (header) {
      start = i + 1
      break
    }
  }
  if (!header) {
    throw new Error(
      'To nie wygląda na raport transakcji PayU. Potrzebne są co najmniej kolumny: data, kwota oraz Trans ID, Order ID albo typ operacji.',
    )
  }
  const h = header
  const get = (r: Cell[], f: Field) => (h[f] === undefined ? null : r[h[f]!])
  const ops: PayuOpInput[] = []
  let skipped = 0
  const seen = new Map<string, number>()
  for (const r of rows.slice(start)) {
    if (!r || r.every(c => c === null || c === undefined || String(c).trim() === '')) continue
    const date = parseDate(get(r, 'date'))
    const amount = parseAmount(get(r, 'amount'))
    if (!date || amount === null || amount === 0) {
      skipped++
      continue
    }
    const opType = str(get(r, 'opType'))
    const kind = kindOf(opType, amount)
    const name =
      str(get(r, 'name')) ?? clean([str(get(r, 'firstName')), str(get(r, 'lastName'))].filter(Boolean).join(' '), 300)
    const address = clean(
      [str(get(r, 'street')), [str(get(r, 'postCode')), str(get(r, 'city'))].filter(Boolean).join(' ')]
        .filter(Boolean)
        .join(', '),
      300,
    )
    const transId = str(get(r, 'transId'))
    const time = str(get(r, 'time'))
    const commission = parseAmount(get(r, 'commission'))
    const op: PayuOpInput = {
      dedupeKey: '',
      kind,
      opType,
      date,
      time,
      amount,
      currency: (str(get(r, 'currency')) ?? str(get(r, 'opCurrency')) ?? 'PLN').toUpperCase().slice(0, 3),
      commission,
      commissionCurrency: str(get(r, 'commissionCurrency'))?.toUpperCase().slice(0, 3) ?? null,
      transId,
      orderId: str(get(r, 'orderId')),
      payuOrderId: str(get(r, 'payuOrderId')),
      sessionId: str(get(r, 'sessionId')),
      description: str(get(r, 'description')),
      description2: str(get(r, 'description2')),
      paymentType: str(get(r, 'paymentType')),
      buyerName: name,
      buyerEmail: str(get(r, 'email'))?.toLowerCase() ?? null,
      buyerPhone: str(get(r, 'phone')),
      buyerAddress: address,
      payoutId: str(get(r, 'payoutId')) ?? str(get(r, 'payoutExtId')),
      posId: str(get(r, 'posId')),
    }
    // Trans ID + typ operacji jednoznacznie wskazuje operację; bez Trans ID – odcisk całego wiersza
    const base = transId
      ? `t:${transId}:${opType ?? kind}`
      : `f:${fingerprint([date, time, amount, op.currency, opType, op.orderId, op.payuOrderId, op.description, op.payoutId, name].join('|'))}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    op.dedupeKey = n > 1 ? `${base}#${n}` : base
    ops.push(op)
  }
  return { ops, skipped }
}

/** Tekst do dopasowania wpłaty do faktury: numer zamówienia, opisy (tu sklepy zwykle wpisują numer faktury). */
export function matchText(op: Pick<PayuOpInput, 'orderId' | 'description' | 'description2' | 'sessionId'>): string {
  return [op.description, op.description2, op.orderId, op.sessionId].filter(Boolean).join(' ')
}

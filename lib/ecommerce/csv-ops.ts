/**
 * Raporty operatorów płatności z pliku (CSV / Excel):
 *  - PayPal: Raporty → Aktywność → „Pobierz raport” (CSV, „Wszystkie transakcje”), nagłówki EN albo PL,
 *  - Przelewy24: panel → Transakcje / Rozliczenia → eksport CSV.
 * Kolumny szukamy po wielu nazwach (bez wielkości liter i znaków diakrytycznych), jak w raporcie PayU.
 * Wiersz = jedna operacja: kwota brutto, prowizja (osobno), rodzaj (wpłata, zwrot, wypłata na rachunek, inna).
 */

import { type Cell } from '@/lib/import/tabular'
import { clean, parseAmount, parseDate } from '@/lib/import/text'
import type { OpKind, SettlementOpInput } from './types'

export type CsvProvider = 'liqpay' | 'wayforpay' | 'paypal'
/** Назва колонки → ключ: малі літери, лише латиниця, кирилиця й цифри (normHeader з tabular прибирає кирилицю). */
export function normHeader(h: unknown): string {
  return String(h ?? '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .replace(/ё/g, 'е')
    .replace(/й/g, 'и')
    .replace(/ї/g, 'і')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9а-яіїєґ]/g, '')
}

type Field =
  | 'date'
  | 'time'
  | 'name'
  | 'type'
  | 'status'
  | 'currency'
  | 'gross'
  | 'fee'
  | 'email'
  | 'txId'
  | 'invoice'
  | 'subject'
  | 'ref'
  | 'order'
  | 'session'
  | 'payout'

const ALIASES: Record<Field, string[]> = {
  date: [
    'date',
    'data',
    'datatransakcji',
    'dataoperacji',
    'datawplaty',
    'datawyplaty',
    'datum',
    'datumtransakcie',
    'датастворення',
    'дата',
    'датаоплати',
    'датаплатежу',
    'датаоперації',
    'датаоперации',
    'датасоздания',
    'createdate',
    'datecreated',
    'processingdate',
  ],
  time: ['time', 'godzina', 'czas', 'cas', 'час', 'время'],
  name: [
    'name',
    'nazwa',
    'nazwisko',
    'imieinazwisko',
    'platnik',
    'klient',
    'meno',
    'платник',
    'плательщик',
    'піб',
    'клієнт',
    'клиент',
    'імʼяплатника',
    'senderfirstname',
    'customer',
    'clientname',
  ],
  type: [
    'type',
    'typ',
    'rodzaj',
    'typtransakcji',
    'rodzajoperacji',
    'typoperacji',
    'balanceimpact',
    'тип',
    'типоперації',
    'типоперации',
    'видоперації',
    'action',
    'transactiontype',
  ],
  status: ['status', 'stan', 'статус', 'стан'],
  currency: ['currency', 'waluta', 'mena', 'валюта', 'currencycode'],
  gross: [
    'gross',
    'brutto',
    'kwota',
    'kwotabrutto',
    'amount',
    'kwotatransakcji',
    'kwotawyplaty',
    'suma',
    'ciastka',
    'сума',
    'сумма',
    'сумаплатежу',
    'сумаоперації',
    'сумаоплати',
    'amountuah',
  ],
  fee: [
    'fee',
    'oplata',
    'prowizja',
    'kwotaprowizji',
    'commission',
    'poplatok',
    'комісія',
    'комиссия',
    'комісіязодержувача',
    'комісіяодержувача',
    'комиссияполучателя',
    'receivercommission',
    'comission',
    'commissionamount',
  ],
  email: [
    'fromemailaddress',
    'zadresuemail',
    'adresemailnadawcy',
    'email',
    'emailklienta',
    'adresemail',
    'емейл',
    'пошта',
    'електроннапошта',
    'senderemail',
    'clientemail',
  ],
  txId: [
    'transactionid',
    'numertransakcji',
    'identyfikatortransakcji',
    'idtransakcji',
    'orderidp24',
    'numerp24',
    'idtransakcie',
    'idплатежу',
    'idплатежа',
    'paymentid',
    'idтранзакції',
    'номертранзакції',
    'транзакція',
    'liqpayorderid',
    'authcode',
    'rrn',
  ],
  invoice: ['invoicenumber', 'numerfaktury', 'cislofaktury', 'номеррахунку', 'рахунок', 'номерсчета'],
  subject: [
    'subject',
    'temat',
    'tytul',
    'opis',
    'description',
    'itemtitle',
    'tytultransakcji',
    'popis',
    'опис',
    'описание',
    'призначення',
    'призначенняплатежу',
    'назначение',
    'товар',
    'productname',
  ],
  ref: ['referencetxnid', 'numerreferencyjnytransakcji', 'identyfikatortransakcjireferencyjnej'],
  order: [
    'orderid',
    'numerzamowienia',
    'idzamowienia',
    'orderreference',
    'idзамовлення',
    'номерзамовлення',
    'замовлення',
    'номерзаказа',
    'заказ',
    'idзаказа',
  ],
  session: ['sessionid', 'idsesji'],
  payout: [
    'payoutid',
    'numerwyplaty',
    'idwyplaty',
    'numerrozliczenia',
    'idrozliczenia',
    'виплата',
    'idвиплати',
    'номервиплати',
    'реєстр',
    'settlementid',
  ],
}

const LOOKUP = new Map<string, Field>()
for (const [f, names] of Object.entries(ALIASES) as [Field, string[]][])
  for (const raw of names) {
    const n = normHeader(raw)
    if (!LOOKUP.has(n)) LOOKUP.set(n, f)
  }

function mapHeader(row: Cell[]): Partial<Record<Field, number>> | null {
  const m: Partial<Record<Field, number>> = {}
  row.forEach((c, i) => {
    const f = LOOKUP.get(normHeader(c))
    if (f && m[f] === undefined) m[f] = i
  })
  return m.date !== undefined && m.gross !== undefined ? m : null
}

/** Rodzaj operacji po opisie typu (PayPal EN/PL, P24) i znaku kwoty. */
export function csvKind(type: string | null, amount: number): OpKind {
  const t = normHeader(type ?? '')
  if (
    /withdraw|wyplat|przelewnarachunek|transfertobank|payout|vyber|vyplat|rozliczenie|виплат|выплат|переказнарахунок|відшкодуван|settlement/.test(
      t,
    )
  )
    return 'payout'
  if (/refund|zwrot|chargeback|reversal|obciazeniezwrotne|vratenie|поверн|возврат|reverse|скасуван/.test(t))
    return 'refund'
  if (/fee|oplata|prowizj|commission|poplatok|комісі|комисси|абонплат/.test(t)) return 'fee'
  if (/conversion|przewalutowanie|holdonbalance|blokad|authori|autoryzac|transfer|przelewmiedzy/.test(t)) return 'other'
  // wpłata od kupującego; ujemna „płatność” to zakup zrobiony z konta operatora (inna operacja)
  if (
    /payment|platnosc|wplata|transakcja|checkout|sale|zakup|platba|pay|оплат|платіж|платеж|покупк|продаж|purchase/.test(
      t,
    ) ||
    !t
  )
    return amount > 0 ? 'payment' : 'other'
  return 'other'
}

const str = (v: Cell) => clean(v instanceof Date ? v.toISOString() : v, 300)

function fingerprint(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16)
}

export interface CsvParseResult {
  ops: SettlementOpInput[]
  skipped: number
}

/** Wiersze z pliku → operacje operatora. Wiersze nieukończone (Pending, Denied, Anulowana) pomijamy. */
export function parseOperatorCsv(provider: CsvProvider, rows: Cell[][]): CsvParseResult {
  let h: Partial<Record<Field, number>> | null = null
  let start = 0
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    h = mapHeader(rows[i] ?? [])
    if (h) {
      start = i + 1
      break
    }
  }
  if (!h) throw new Error('Не вдалося розпізнати звіт. Потрібні щонайменше колонки з датою і сумою.')
  const head = h
  const get = (r: Cell[], f: Field) => (head[f] === undefined ? null : r[head[f]!])
  const ops: SettlementOpInput[] = []
  const seen = new Map<string, number>()
  let skipped = 0
  for (const r of rows.slice(start)) {
    if (!r || r.every(c => c === null || c === undefined || String(c).trim() === '')) continue
    const date = parseDate(get(r, 'date'))
    const gross = parseAmount(get(r, 'gross'))
    const status = normHeader(str(get(r, 'status')) ?? '')
    if (
      !date ||
      gross === null ||
      gross === 0 ||
      /pending|oczekuj|denied|odrzuc|anulow|cancel|failed|nieudan|blokow|failure|error|declin|expired|voided|processing|waitaccept|неуспіш|невдал|відхил|очіку|ожида|скасов|помилк|отклон/.test(
        status,
      )
    ) {
      skipped++
      continue
    }
    const type = str(get(r, 'type'))
    const kind = csvKind(type, gross)
    const fee = parseAmount(get(r, 'fee'))
    const txId = str(get(r, 'txId'))
    const time = str(get(r, 'time'))
    const currency = (str(get(r, 'currency')) ?? 'UAH').toUpperCase().slice(0, 3)
    const subject =
      [str(get(r, 'subject')), str(get(r, 'invoice')), str(get(r, 'order')), str(get(r, 'session'))]
        .filter(Boolean)
        .join(' · ') || null
    const base = txId
      ? `${provider}:${txId}:${kind}`
      : `${provider}:f:${fingerprint([date, time, gross, fee, currency, type, subject, str(get(r, 'email'))].join('|'))}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    const occurredAt = /^\d{1,2}:\d{2}/.test(time ?? '')
      ? `${date}T${(time as string).padStart(8, '0').slice(0, 8)}`
      : `${date}T12:00:00`
    ops.push({
      dedupeKey: n > 1 ? `${base}#${n}` : base,
      provider,
      kind,
      opType: type,
      occurredAt,
      opDate: date,
      amount: kind === 'payout' ? -Math.abs(gross) : gross,
      currency,
      fee: fee ? -Math.abs(fee) : null,
      externalId: txId,
      paymentId: str(get(r, 'session')) ?? str(get(r, 'ref')),
      orderExternalId: str(get(r, 'order')) ?? str(get(r, 'invoice')),
      payoutId: str(get(r, 'payout')) ?? (kind === 'payout' ? (txId ?? base) : null),
      wallet: null,
      participant: [str(get(r, 'name')), str(get(r, 'email'))?.toLowerCase()].filter(Boolean).join(' · ') || null,
      description: subject,
    })
  }
  return { ops, skipped }
}

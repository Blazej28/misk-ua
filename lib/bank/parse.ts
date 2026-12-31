import { XMLParser } from 'fast-xml-parser'
import { round2 } from '@/lib/utils'

/**
 * Parsowanie wyciągów bankowych: MT940 (polskie odmiany z polem :86: w podpolach ~xx lub <xx),
 * camt.053 (XML ISO 20022) i CSV z historii rachunku (wykrywanie kolumn po nagłówkach).
 */

export interface ParsedTx {
  booking_date: string
  amount: number
  currency: string
  counterparty_name: string | null
  counterparty_account: string | null
  title: string | null
  bank_ref: string | null
}

export interface ParsedStatement {
  format: 'mt940' | 'camt' | 'csv'
  account: string | null
  transactions: ParsedTx[]
  warnings: string[]
  /** NIP posiadacza rachunku z nagłówka pliku CSV (gdy bank go podaje) – do sprawdzenia, czy to wyciąg tej firmy */
  ownerNip?: string | null
}

/** Dekoduje plik: UTF-8, a jeśli są błędne znaki — Windows-1250 (częste w polskich bankach). */
export function decodeStatement(buf: Uint8Array): string {
  const utf = new TextDecoder('utf-8', { fatal: false }).decode(buf)
  if (!utf.includes('�')) return utf.replace(/^﻿/, '')
  try {
    return new TextDecoder('windows-1250').decode(buf)
  } catch {
    return utf
  }
}

export function parseStatement(text: string): ParsedStatement {
  const t = text.trim()
  if (/<(\w+:)?BkToCstmrStmt|<(\w+:)?BkToCstmrAcctRpt/.test(t)) return parseCamt(t)
  if (/^:20:|\n:20:/.test(t) && /:61:/.test(t)) return parseMt940(t)
  return parseCsv(t)
}

/** Data RRRR-MM-DD istniejąca w kalendarzu (2026-02-31, 2026-13-01 – nie; baza i findExisting by się na nich wywróciły). */
export function isValidDay(d: string | null | undefined): boolean {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false
  const t = new Date(`${d}T12:00:00Z`)
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d
}
/** Kwota mieszcząca się w bank_transactions.amount (numeric(15,2)) */
const MAX_AMOUNT = 9_999_999_999_999.99
const okAmount = (n: number) => Number.isFinite(n) && n !== 0 && Math.abs(n) <= MAX_AMOUNT
/** Ostrzeżenie o pominiętych operacjach (wcześniej znikały bez śladu albo wywracały zapis). */
function skippedWarning(badDate: number, badAmount: number): string[] {
  const out: string[] = []
  if (badDate) out.push(`Pominięto ${badDate} operacji z nieprawidłową datą (np. 31.02). Sprawdź plik z banku.`)
  if (badAmount) out.push(`Pominięto ${badAmount} operacji z nieczytelną albo zbyt dużą kwotą. Sprawdź plik z banku.`)
  return out
}

const clean = (s: string | null | undefined) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim()
  return v || null
}
const cleanAcc = (s: string | null | undefined) => {
  const v = (s ?? '').replace(/[\s-]/g, '').toUpperCase()
  return v || null
}

// ---------------------------------------------------------------- MT940

function mtDate(yymmdd: string) {
  const y = Number(yymmdd.slice(0, 2))
  return `${y < 70 ? 2000 + y : 1900 + y}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`
}

/**
 * Data księgowania z :61: (YYMMDD = data waluty, MMDD = data księgowania). Wyciągi PDF, historia rachunku
 * i połączenie z bankiem mają datę księgowania — z datą waluty płatności kartą z końca miesiąca trafiały
 * na inny dzień niż w wyciągu za poprzedni miesiąc i były brane za jego duplikaty.
 */
export function mtBookingDate(valueYymmdd: string, entryMmdd?: string | null) {
  const value = mtDate(valueYymmdd)
  if (!entryMmdd || !/^\d{4}$/.test(entryMmdd)) return value
  const vm = Number(value.slice(5, 7))
  const em = Number(entryMmdd.slice(0, 2))
  let year = Number(value.slice(0, 4))
  if (vm >= 11 && em <= 2)
    year++ // waluta w grudniu, księgowanie w styczniu
  else if (vm <= 2 && em >= 11) year-- // korekta wsteczna
  const d = `${year}-${entryMmdd.slice(0, 2)}-${entryMmdd.slice(2, 4)}`
  return Number.isNaN(Date.parse(d)) ? value : d
}

/** Podpola :86: — format ~20…~25 (tytuł), ~27/~28 albo ~32/~33 (nazwa), ~38 (rachunek) lub z separatorem <. */
function parse86(raw: string) {
  const s = raw.replace(/\r?\n/g, '')
  const sepMatch = s.match(/[~<^](\d{2})/)
  if (!sepMatch) return { title: clean(s), name: null, account: null }
  const sep = sepMatch[0][0]
  const parts: Record<string, string> = {}
  const re = new RegExp(`\\${sep}(\\d{2})([^\\${sep}]*)`, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) parts[m[1]] = (parts[m[1]] ?? '') + m[2]
  const join = (keys: string[]) => clean(keys.map(k => parts[k] ?? '').join(''))
  return {
    title: join(['20', '21', '22', '23', '24', '25', '26']),
    // Nazwa kontrahenta: ~27–~29 i ~60–~63 (np. PKO), a w układzie ZBP (np. ING, eksport z MiSK) ~32–~33
    name: join(['27', '28', '29', '60', '61', '62', '63']) || join(['32', '33']),
    account: cleanAcc(parts['38'] ?? (parts['30'] && parts['31'] ? parts['30'] + parts['31'] : null)),
  }
}

export function parseMt940(text: string): ParsedStatement {
  const warnings: string[] = []
  const lines = text.replace(/\r/g, '').split('\n')
  // Sklejamy wieloliniowe pola: nowe pole zaczyna się od :NN: lub :NNX:
  const fields: { tag: string; value: string }[] = []
  for (const line of lines) {
    const m = line.match(/^:(\d{2}[A-Z]?):(.*)$/)
    if (m) fields.push({ tag: m[1], value: m[2] })
    else if (fields.length && line.trim() && !/^-}?$/.test(line.trim())) fields[fields.length - 1].value += '\n' + line
  }
  let account: string | null = null
  let currency = 'UAH'
  const out: ParsedTx[] = []
  let badDate = 0
  let badAmount = 0
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i]
    if (f.tag === '25' && !account) account = cleanAcc(f.value.replace(/^\/?/, '').split('/').pop())
    if (f.tag === '60F' || f.tag === '60M') {
      const c = f.value.match(/^[CD]\d{6}([A-Z]{3})/)
      if (c) currency = c[1]
    }
    if (f.tag !== '61') continue
    // :61:YYMMDD[MMDD]C|D|RC|RD[kod waluty]kwota,NNN...
    const m = f.value.match(/^(\d{6})(\d{4})?(R?[CD])[A-Z]?(\d+,\d{0,2})N?([A-Z0-9]{3})?([^\n/]*)(?:\/\/([^\n]*))?/)
    if (!m) {
      warnings.push(`Nie rozpoznano linii :61: ${f.value.slice(0, 40)}`)
      continue
    }
    const sign = m[3].endsWith('C') ? (m[3].startsWith('R') ? -1 : 1) : m[3].startsWith('R') ? 1 : -1
    const amount = sign * Number(m[4].replace(',', '.'))
    const bookingDate = mtBookingDate(m[1], m[2])
    if (!isValidDay(bookingDate)) {
      badDate++
      continue
    }
    if (!okAmount(round2(amount))) {
      badAmount++
      continue
    }
    const next = fields[i + 1]?.tag === '86' ? parse86(fields[i + 1].value) : { title: null, name: null, account: null }
    const extra = f.value.split('\n').slice(1).join(' ')
    out.push({
      booking_date: bookingDate,
      amount: Math.round(amount * 100) / 100,
      currency,
      counterparty_name: next.name,
      counterparty_account: next.account,
      title: next.title ?? clean(extra),
      bank_ref: clean((m[7] ?? '') || (/^NONREF$/i.test(m[6] ?? '') ? '' : m[6])),
    })
  }
  warnings.push(...skippedWarning(badDate, badAmount))
  return { format: 'mt940', account, transactions: out, warnings }
}

// ---------------------------------------------------------------- camt.053

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const arr = (v: any): any[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v])
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const txt = (v: any): string | null =>
  v === undefined || v === null ? null : typeof v === 'object' ? (v['#text'] ?? null) : String(v)

export function parseCamt(text: string): ParsedStatement {
  const p = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@',
    removeNSPrefix: true,
    parseTagValue: false,
  })
  const doc = p.parse(text)
  const root = doc?.Document?.BkToCstmrStmt ?? doc?.Document?.BkToCstmrAcctRpt
  const stmts = arr(root?.Stmt ?? root?.Rpt)
  const out: ParsedTx[] = []
  let account: string | null = null
  let badDate = 0
  let badAmount = 0
  for (const st of stmts) {
    account = account ?? cleanAcc(txt(st?.Acct?.Id?.IBAN) ?? txt(st?.Acct?.Id?.Othr?.Id))
    for (const e of arr(st?.Ntry)) {
      if (txt(e?.Sts?.Cd ?? e?.Sts) === 'PDNG') continue
      const credit = txt(e?.CdtDbtInd) === 'CRDT'
      const amt = Number(txt(e?.Amt) ?? NaN)
      const bookingDate = (txt(e?.BookgDt?.Dt) ?? txt(e?.BookgDt?.DtTm) ?? txt(e?.ValDt?.Dt) ?? '').slice(0, 10)
      if (!bookingDate) continue
      if (!isValidDay(bookingDate)) {
        badDate++
        continue
      }
      if (!okAmount(round2(amt))) {
        badAmount++
        continue
      }
      const ccy = e?.Amt?.['@Ccy'] ?? 'UAH'
      const tx = arr(e?.NtryDtls?.TxDtls)[0] ?? {}
      const party = credit ? tx?.RltdPties?.Dbtr : tx?.RltdPties?.Cdtr
      const partyAcc = credit ? tx?.RltdPties?.DbtrAcct : tx?.RltdPties?.CdtrAcct
      const ustrd = arr(tx?.RmtInf?.Ustrd).map(txt).filter(Boolean).join(' ')
      const strd = arr(tx?.RmtInf?.Strd)
        .map(
          s =>
            txt(s?.CdtrRefInf?.Ref) ??
            arr(s?.RfrdDocInf)
              .map(d => txt(d?.Nb))
              .join(' '),
        )
        .filter(Boolean)
        .join(' ')
      out.push({
        booking_date: bookingDate,
        amount: Math.round((credit ? amt : -amt) * 100) / 100,
        currency: ccy,
        counterparty_name: clean(txt(party?.Nm) ?? txt(party?.Pty?.Nm)),
        counterparty_account: cleanAcc(txt(partyAcc?.Id?.IBAN) ?? txt(partyAcc?.Id?.Othr?.Id)),
        title: clean([ustrd, strd, txt(e?.AddtlNtryInf)].filter(Boolean).join(' ')),
        bank_ref: clean(txt(e?.AcctSvcrRef) ?? txt(tx?.Refs?.AcctSvcrRef) ?? txt(tx?.Refs?.EndToEndId)),
      })
    }
  }
  return { format: 'camt', account, transactions: out, warnings: skippedWarning(badDate, badAmount) }
}

// ---------------------------------------------------------------- CSV

function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (c === '"') q = false
      else cur += c
    } else if (c === '"') q = true
    else if (c === sep) {
      out.push(cur)
      cur = ''
    } else cur += c
  }
  out.push(cur)
  return out.map(s => s.trim())
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Kwota w formacie „1 234,56”, „-1234.56”, „1.234,56 PLN”. */
export function parseAmount(raw: string | undefined): number | null {
  if (!raw) return null
  let s = raw.replace(/[\s ]|UAH|PLN|EUR|USD|грн\.?|₴|zł/gi, '').replace(/\u2212/g, '-')
  if (!s) return null
  // Minus na końcu („50,00-”) albo kwota w nawiasie („(25,00)”) – zapisy obciążeń w części banków i arkuszy
  const paren = /^\((.+)\)$/.exec(s)
  if (paren) s = `-${paren[1]}`
  else if (/^[^-].*-$/.test(s)) s = `-${s.slice(0, -1)}`
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')
  else s = s.replace(/,/g, '')
  const n = Number(s)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

export function parseDate(raw: string | undefined): string | null {
  const d = dateLike(raw)
  return d && isValidDay(d) ? d : null
}

/** Zapis wyglądający na datę (bez sprawdzenia kalendarza): „31.02.2026” → 2026-02-31. */
function dateLike(raw: string | undefined): string | null {
  if (!raw) return null
  const s = raw.trim()
  let m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4})/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  return null
}

const COLS = {
  date: [
    'data ksiegowania',
    'data operacji',
    'data transakcji',
    'data waluty',
    'data',
    'date',
    'booking date',
    'completed date',
    'started date',
  ],
  amount: ['kwota operacji', 'kwota transakcji', 'kwota', 'amount', 'wartosc'],
  credit: ['uznania', 'wplywy', 'uznanie', 'wplyw', 'credit'],
  debit: ['obciazenia', 'wydatki', 'obciazenie', 'debit'],
  currency: ['waluta', 'currency'],
  title: [
    'tytul',
    'tytul operacji',
    'opis operacji',
    'opis transakcji',
    'szczegoly',
    'opis',
    'description',
    'reference',
  ],
  name: [
    'nadawca odbiorca',
    'kontrahent',
    'nazwa kontrahenta',
    'nadawca',
    'dane kontrahenta',
    'odbiorca nadawca',
    'nazwa nadawcy',
    'payer',
    'counterparty',
  ],
  account: [
    'rachunek kontrahenta',
    'numer rachunku kontrahenta',
    'rachunek nadawcy',
    'nr rachunku',
    'konto kontrahenta',
    'rachunek',
    'iban',
  ],
  side: [
    'wn ma',
    'winien ma',
    'obciazenie uznanie',
    'uznanie obciazenie',
    'obciazenia uznania',
    'strona',
    'strona operacji',
    'd c',
    'dc',
    'debit credit',
    'credit debit',
    'cr dr',
    'dr cr',
    'kierunek',
    'znak',
    'typ',
    'typ operacji',
    'typ transakcji',
    'rodzaj operacji',
    'type',
  ],
  ref: ['numer referencyjny', 'id transakcji', 'referencja', 'id'],
}

/** Strona operacji z osobnej kolumny: -1 obciążenie, 1 uznanie, null – wartość nic nie mówi o stronie. */
export function sideOf(raw: string | undefined): 1 | -1 | null {
  const s = (raw ?? '').trim()
  if (s === '-' || s === '\u2212') return -1
  if (s === '+') return 1
  const v = norm(s)
  if (
    /^(wn|winien|d|dt|dr|db|dbit|debet|debit|obciazen(ie|ia)|wydatek|wydatki|wyplata|wychodzac[aey]|rozchod)( |$)/.test(
      v,
    )
  )
    return -1
  if (/^(ma|c|ct|cr|crdt|kredyt|credit|uznani[ae]|wplyw|wplywy|wplata|przychodzac[aey]|przychod)( |$)/.test(v)) return 1
  return null
}

/** Kolumny, których jedynym zadaniem jest strona operacji: nieznana wartość = nie zgadujemy. */
const SIDE_ONLY =
  /^(wn ma|winien ma|obciazeni[ea] uznani[ea]|uznanie obciazenie|strona|strona operacji|d c|dc|debit credit|credit debit|cr dr|dr cr)$/

function findCol(head: string[], names: string[]) {
  for (const n of names) {
    const i = head.findIndex(h => h === n)
    if (i >= 0) return i
  }
  for (const n of names) {
    const i = head.findIndex(h => h.startsWith(n) || h.includes(n))
    if (i >= 0) return i
  }
  return -1
}

/**
 * Linie CSV z uwzględnieniem cudzysłowów: enter w polu „Opis” w cudzysłowie nie dzieli operacji na dwa wiersze
 * (wcześniej taka operacja znikała bez ostrzeżenia – test).
 */
function csvRecords(text: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (const line of text.replace(/\r/g, '').split('\n')) {
    cur = cur ? `${cur} ${line}` : line
    for (const ch of line) if (ch === '"') quoted = !quoted
    if (!quoted) {
      out.push(cur)
      cur = ''
    }
  }
  if (cur) out.push(cur)
  return out.filter(l => l.trim())
}

export function parseCsv(text: string): ParsedStatement {
  const lines = csvRecords(text)
  const warnings: string[] = []
  // Nagłówek: pierwsza linia (z pierwszych 40), w której są kolumny daty i kwoty
  let headIdx = -1
  let sep = ';'
  let head: string[] = []
  for (let i = 0; i < Math.min(lines.length, 40); i++) {
    for (const s of [';', ',', '\t']) {
      const h = splitCsvLine(lines[i], s).map(norm)
      if (h.length < 3) continue
      if (findCol(h, COLS.date) >= 0 && (findCol(h, COLS.amount) >= 0 || findCol(h, COLS.credit) >= 0)) {
        headIdx = i
        sep = s
        head = h
        break
      }
    }
    if (headIdx >= 0) break
  }
  if (headIdx < 0)
    return {
      format: 'csv',
      account: null,
      transactions: [],
      warnings: [
        'Nie rozpoznano kolumn w pliku CSV (szukam „Data” i „Kwota”). Wyeksportuj wyciąg jako MT940 albo CSV z nagłówkami.',
      ],
    }
  const c = Object.fromEntries(Object.entries(COLS).map(([k, v]) => [k, findCol(head, v)])) as Record<
    keyof typeof COLS,
    number
  >
  // „Strona” tylko z dokładnej nazwy: „Typ karty” czy „Rodzaj” z opisem nie mogą zmieniać znaku kwoty.
  // Złożona nazwa („Obciążenie/Uznanie”, „Wn/Ma”) to strona, a nie kolumna z kwotą obciążeń albo uznań.
  c.side = head.findIndex(h => COLS.side.includes(h) && SIDE_ONLY.test(h))
  if (c.side < 0) c.side = head.findIndex(h => COLS.side.includes(h))
  if (c.side >= 0) for (const k of ['credit', 'debit'] as const) if (c[k] === c.side) c[k] = -1
  const notStatement = notStatementReason(
    head.filter((_, i) => i !== c.side),
    c,
  )
  if (notStatement) return { format: 'csv', account: null, transactions: [], warnings: [notStatement] }
  const pre = csvPreamble(lines.slice(0, headIdx))
  // „Kwota” nie może wskazywać na kolumnę uznań/obciążeń, a „Rachunek” nie może być kolumną kwoty
  if (c.amount >= 0 && (c.amount === c.credit || c.amount === c.debit)) c.amount = -1
  // Plik z choć jedną kwotą na minus ma znaki w kwotach: kolumna ze stroną niczego nie zmienia
  const signed =
    c.amount >= 0 && lines.slice(headIdx + 1).some(l => (parseAmount(splitCsvLine(l, sep)[c.amount]) ?? 0) < 0)
  const out: ParsedTx[] = []
  let badDate = 0
  let badAmount = 0
  let badSide = 0
  for (const line of lines.slice(headIdx + 1)) {
    const v = splitCsvLine(line, sep)
    const date = parseDate(v[c.date])
    if (!date) {
      // Wiersz z datą, której nie ma w kalendarzu (31.02) – ostrzeżenie zamiast cichego pominięcia;
      // wiersze bez daty (podsumowania, saldo) pomijamy jak dotąd
      if (dateLike(v[c.date])) badDate++
      continue
    }
    let amount = c.amount >= 0 ? parseAmount(v[c.amount]) : null
    if (amount === null) {
      const cr = c.credit >= 0 ? parseAmount(v[c.credit]) : null
      const db = c.debit >= 0 ? parseAmount(v[c.debit]) : null
      if (cr) amount = Math.abs(cr)
      else if (db) amount = -Math.abs(db)
    }
    if (amount === null || !okAmount(amount)) {
      const raw = [c.amount, c.credit, c.debit].filter(i => i >= 0).map(i => (v[i] ?? '').trim())
      // „0,00” i pusta kolumna to nie operacja; nieczytelna albo zbyt duża kwota – ostrzeżenie
      if (raw.some(x => x && parseAmount(x) !== 0)) badAmount++
      continue
    }
    // Kwota bez minusa i strona w osobnej kolumnie: wydatek nie może wejść jako wpływ
    if (c.side >= 0 && c.amount >= 0 && !signed) {
      const side = sideOf(v[c.side])
      if (side === -1) amount = -amount
      else if (side === null && SIDE_ONLY.test(head[c.side])) {
        badSide++
        continue
      }
    }
    const cur = c.currency >= 0 ? (v[c.currency] || '').toUpperCase().trim() : ''
    out.push({
      booking_date: date,
      amount,
      currency: /^[A-Z]{3}$/.test(cur) ? cur : 'UAH',
      counterparty_name: c.name >= 0 ? clean(v[c.name]) : null,
      counterparty_account: c.account >= 0 ? cleanAcc(v[c.account]?.replace(/^'/, '')) : null,
      title: c.title >= 0 ? clean(v[c.title]) : null,
      bank_ref: c.ref >= 0 && c.ref !== c.title ? clean(v[c.ref]) : null,
    })
  }
  warnings.push(...skippedWarning(badDate, badAmount))
  if (badSide)
    warnings.push(
      `Pominięto operacje (${badSide}), przy których nie wiadomo, czy to wpływ, czy wydatek: kolumna „${splitCsvLine(lines[headIdx], sep)[c.side]}” ma nieznaną wartość. Wgraj wyciąg w formacie MT940 albo popraw tę kolumnę.`,
    )
  if (!out.length) warnings.push('W pliku CSV nie znaleziono operacji z datą i kwotą')
  return { format: 'csv', account: pre.account, transactions: out, warnings, ownerNip: pre.nip }
}

/** Kolumny zestawień z programów księgowych (faktury, koszty, zapisy księgowe) – takich plików nie bierzemy za wyciąg. */
const NOT_STATEMENT_COLS = [
  'netto',
  'brutto',
  'nr faktury',
  'numer faktury',
  'nr dokumentu',
  'numer dokumentu',
  'nr dowodu',
  'stawka vat',
  'kwota vat',
  'konto wn',
  'konto ma',
  'winien',
  'termin platnosci',
  'nip',
]

const NOT_STATEMENT_HELP = 'Wgraj wyciąg z banku: MT940, camt.053 (XML), CSV z historii rachunku albo PDF.'

/**
 * Plik CSV, który nie jest wyciągiem (np. zestawienie faktur albo kosztów z innego programu): zwraca powód odrzucenia.
 * Wyciąg z banku zawsze ma tytuł przelewu albo rachunek kontrahenta i nie ma kolumn netto / brutto / numer faktury.
 */
export function notStatementReason(head: string[], c: Record<keyof typeof COLS, number>): string | null {
  const found = NOT_STATEMENT_COLS.filter(n => head.some(h => h === n || h.startsWith(`${n} `) || h.endsWith(` ${n}`)))
  if (found.length) {
    return `To nie wygląda na wyciąg bankowy, tylko na zestawienie faktur lub kosztów (kolumny: ${found.slice(0, 3).join(', ')}). Nic nie zapisano. ${NOT_STATEMENT_HELP}`
  }
  if (c.title < 0 && c.account < 0) {
    return `W pliku nie ma kolumny z tytułem przelewu ani z rachunkiem kontrahenta, więc to nie wygląda na wyciąg bankowy. Nic nie zapisano. ${NOT_STATEMENT_HELP}`
  }
  return null
}

/** Linie nad nagłówkiem tabeli (bank podaje tam rachunek i posiadacza): numer rachunku i NIP posiadacza. */
export function csvPreamble(lines: string[]): { account: string | null; nip: string | null } {
  let account: string | null = null
  let nip: string | null = null
  for (const line of lines) {
    if (!account) {
      const m = line.replace(/[\s-]/g, '').match(/(?:PL)?(\d{26})(?!\d)/)
      if (m) account = m[1]
    }
    if (!nip) {
      const m = line.match(/NIP\D{0,5}((?:\d[\s-]?){10})(?!\d)/i)
      if (m) nip = m[1].replace(/\D/g, '')
    }
  }
  return { account, nip }
}

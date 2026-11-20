import { XMLParser } from 'fast-xml-parser'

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

/** Podpola :86: — format ~20…~25 (tytuł), ~27/~28 (nazwa), ~38 (rachunek) lub z separatorem <. */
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
    name: join(['27', '28', '29', '60', '61', '62', '63']),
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
  let currency = 'PLN'
  const out: ParsedTx[] = []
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
    const next = fields[i + 1]?.tag === '86' ? parse86(fields[i + 1].value) : { title: null, name: null, account: null }
    const extra = f.value.split('\n').slice(1).join(' ')
    out.push({
      booking_date: mtDate(m[1]),
      amount: Math.round(amount * 100) / 100,
      currency,
      counterparty_name: next.name,
      counterparty_account: next.account,
      title: next.title ?? clean(extra),
      bank_ref: clean((m[7] ?? '') || (/^NONREF$/i.test(m[6] ?? '') ? '' : m[6])),
    })
  }
  return { format: 'mt940', account, transactions: out, warnings }
}

// ---------------------------------------------------------------- camt.053

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const arr = (v: any): any[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v])
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const txt = (v: any): string | null => (v === undefined || v === null ? null : typeof v === 'object' ? (v['#text'] ?? null) : String(v))

export function parseCamt(text: string): ParsedStatement {
  const p = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', removeNSPrefix: true, parseTagValue: false })
  const doc = p.parse(text)
  const root = doc?.Document?.BkToCstmrStmt ?? doc?.Document?.BkToCstmrAcctRpt
  const stmts = arr(root?.Stmt ?? root?.Rpt)
  const out: ParsedTx[] = []
  let account: string | null = null
  for (const st of stmts) {
    account = account ?? cleanAcc(txt(st?.Acct?.Id?.IBAN) ?? txt(st?.Acct?.Id?.Othr?.Id))
    for (const e of arr(st?.Ntry)) {
      if (txt(e?.Sts?.Cd ?? e?.Sts) === 'PDNG') continue
      const credit = txt(e?.CdtDbtInd) === 'CRDT'
      const amt = Number(txt(e?.Amt) ?? 0)
      const ccy = e?.Amt?.['@Ccy'] ?? 'PLN'
      const tx = arr(e?.NtryDtls?.TxDtls)[0] ?? {}
      const party = credit ? tx?.RltdPties?.Dbtr : tx?.RltdPties?.Cdtr
      const partyAcc = credit ? tx?.RltdPties?.DbtrAcct : tx?.RltdPties?.CdtrAcct
      const ustrd = arr(tx?.RmtInf?.Ustrd).map(txt).filter(Boolean).join(' ')
      const strd = arr(tx?.RmtInf?.Strd)
        .map(s => txt(s?.CdtrRefInf?.Ref) ?? arr(s?.RfrdDocInf).map(d => txt(d?.Nb)).join(' '))
        .filter(Boolean)
        .join(' ')
      out.push({
        booking_date: (txt(e?.BookgDt?.Dt) ?? txt(e?.BookgDt?.DtTm) ?? txt(e?.ValDt?.Dt) ?? '').slice(0, 10),
        amount: Math.round((credit ? amt : -amt) * 100) / 100,
        currency: ccy,
        counterparty_name: clean(txt(party?.Nm) ?? txt(party?.Pty?.Nm)),
        counterparty_account: cleanAcc(txt(partyAcc?.Id?.IBAN) ?? txt(partyAcc?.Id?.Othr?.Id)),
        title: clean([ustrd, strd, txt(e?.AddtlNtryInf)].filter(Boolean).join(' ')),
        bank_ref: clean(txt(e?.AcctSvcrRef) ?? txt(tx?.Refs?.AcctSvcrRef) ?? txt(tx?.Refs?.EndToEndId)),
      })
    }
  }
  return { format: 'camt', account, transactions: out.filter(t => t.booking_date), warnings: [] }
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
  let s = raw.replace(/[\s ]|PLN|EUR|USD|zł/gi, '')
  if (!s) return null
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')
  else s = s.replace(/,/g, '')
  const n = Number(s)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

export function parseDate(raw: string | undefined): string | null {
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
  date: ['data ksiegowania', 'data operacji', 'data transakcji', 'data waluty', 'data', 'date', 'booking date', 'completed date', 'started date'],
  amount: ['kwota operacji', 'kwota transakcji', 'kwota', 'amount', 'wartosc'],
  credit: ['uznania', 'wplywy', 'uznanie', 'wplyw', 'credit'],
  debit: ['obciazenia', 'wydatki', 'obciazenie', 'debit'],
  currency: ['waluta', 'currency'],
  title: ['tytul', 'tytul operacji', 'opis operacji', 'opis transakcji', 'szczegoly', 'opis', 'description', 'reference'],
  name: ['nadawca odbiorca', 'kontrahent', 'nazwa kontrahenta', 'nadawca', 'dane kontrahenta', 'odbiorca nadawca', 'nazwa nadawcy', 'payer', 'counterparty'],
  account: ['rachunek kontrahenta', 'numer rachunku kontrahenta', 'rachunek nadawcy', 'nr rachunku', 'konto kontrahenta', 'rachunek', 'iban'],
  ref: ['numer referencyjny', 'id transakcji', 'referencja', 'id'],
}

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

export function parseCsv(text: string): ParsedStatement {
  const lines = text.replace(/\r/g, '').split('\n').filter(l => l.trim())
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
  if (headIdx < 0) return { format: 'csv', account: null, transactions: [], warnings: ['Nie rozpoznano kolumn w pliku CSV (szukam „Data” i „Kwota”). Wyeksportuj wyciąg jako MT940 albo CSV z nagłówkami.'] }
  const c = Object.fromEntries(Object.entries(COLS).map(([k, v]) => [k, findCol(head, v)])) as Record<keyof typeof COLS, number>
  // „Kwota” nie może wskazywać na kolumnę uznań/obciążeń, a „Rachunek” nie może być kolumną kwoty
  if (c.amount >= 0 && (c.amount === c.credit || c.amount === c.debit)) c.amount = -1
  const out: ParsedTx[] = []
  for (const line of lines.slice(headIdx + 1)) {
    const v = splitCsvLine(line, sep)
    const date = parseDate(v[c.date])
    if (!date) continue
    let amount = c.amount >= 0 ? parseAmount(v[c.amount]) : null
    if (amount === null) {
      const cr = c.credit >= 0 ? parseAmount(v[c.credit]) : null
      const db = c.debit >= 0 ? parseAmount(v[c.debit]) : null
      if (cr) amount = Math.abs(cr)
      else if (db) amount = -Math.abs(db)
    }
    if (amount === null || amount === 0) continue
    const cur = c.currency >= 0 ? (v[c.currency] || '').toUpperCase().trim() : ''
    out.push({
      booking_date: date,
      amount,
      currency: /^[A-Z]{3}$/.test(cur) ? cur : 'PLN',
      counterparty_name: c.name >= 0 ? clean(v[c.name]) : null,
      counterparty_account: c.account >= 0 ? cleanAcc(v[c.account]?.replace(/^'/, '')) : null,
      title: c.title >= 0 ? clean(v[c.title]) : null,
      bank_ref: c.ref >= 0 && c.ref !== c.title ? clean(v[c.ref]) : null,
    })
  }
  if (!out.length) warnings.push('W pliku CSV nie znaleziono operacji z datą i kwotą')
  return { format: 'csv', account: null, transactions: out, warnings }
}

/** Klucz do pomijania duplikatów przy ponownym wgraniu (ten sam wyciąg lub nakładające się okresy). */
export function dedupeKey(t: ParsedTx, accountId: string | null) {
  const base = [accountId ?? '', t.booking_date, t.amount.toFixed(2), t.bank_ref ?? '', (t.title ?? '').slice(0, 120), t.counterparty_account ?? ''].join('|')
  let h = 0x811c9dc5
  for (let i = 0; i < base.length; i++) {
    h ^= base.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return `${t.booking_date}:${t.amount.toFixed(2)}:${h.toString(16)}:${base.length}`
}

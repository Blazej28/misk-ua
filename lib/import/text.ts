import { hasTaxIdLength } from '@/lib/country/ua/ids'

/** Pomocnicze funkcje do odczytu plików z innych programów (CSV, liczby, daty, NIP). */

/** Dekoduje bajty pliku: UTF-8 (także z BOM), a gdy to nie UTF-8 — Windows-1250 (polski Excel). */
export function decodeText(bytes: Uint8Array): string {
  // „Tekst Unicode” z Excela to UTF-16 z BOM
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '')
  } catch {
    return new TextDecoder('windows-1250').decode(bytes)
  }
}

/** Rozpoznaje separator CSV po pierwszych wierszach (; , tab |). */
export function detectDelimiter(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .filter(l => l.trim())
    .slice(0, 5)
  const candidates = [';', '\t', ',', '|']
  let best = ';'
  let bestScore = -1
  for (const d of candidates) {
    const counts = lines.map(l => splitCsvLine(l, d).length)
    if (!counts.length || counts[0] < 2) continue
    const consistent = counts.every(c => c === counts[0])
    const score = counts[0] * (consistent ? 2 : 1)
    if (score > bestScore) {
      bestScore = score
      best = d
    }
  }
  return best
}

function splitCsvLine(line: string, d: string): string[] {
  return parseCsv(line, d)[0] ?? []
}

/** Parser CSV z cudzysłowami ("a;b", "" jako "), wierszami wielolinijkowymi w cudzysłowie. */
export function parseCsv(text: string, delimiter?: string): string[][] {
  const d = delimiter ?? detectDelimiter(text)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += c
      continue
    }
    if (c === '"' && field === '') inQuotes = true
    else if (c === d) {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      field = ''
      if (row.some(f => f.trim() !== '')) rows.push(row)
      row = []
    } else field += c
  }
  row.push(field)
  if (row.some(f => f.trim() !== '')) rows.push(row)
  return rows.map(r => r.map(f => f.trim()))
}

/** Liczba z polskiego zapisu: „1 234,56”, „1.234,56”, „1234.56”, „-12,5 zł”. */
export function parseAmount(v: unknown): number | null {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  let s = String(v).trim().replace(/ /g, ' ')
  if (!s) return null
  s = s.replace(/[^\d,.\-−]/g, '').replace('−', '-')
  if (!/\d/.test(s)) return null
  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')
  if (lastComma > -1 && lastDot > -1) {
    // Separator dziesiętny to ten, który występuje jako ostatni
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  } else if (lastComma > -1) {
    const parts = s.split(',')
    s = parts.length > 2 ? parts.join('') : s.replace(',', '.')
  } else if (lastDot > -1 && s.split('.').length > 2) {
    s = s.replace(/\./g, '')
  }
  const n = Number(s)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Data do formatu RRRR-MM-DD z: 2025-03-07, 07.03.2025, 07-03-2025, 7/3/2025, daty z Excela. */
export function parseDate(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`
  }
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    // Numer seryjny daty w Excelu (dni od 1899-12-30)
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000)
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
  }
  const s = String(v).trim()
  let m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/)
  if (m) return valid(+m[1], +m[2], +m[3])
  m = s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4})/)
  if (m) return valid(+m[3], +m[2], +m[1])
  return null
}

function valid(y: number, mo: number, d: number): string | null {
  if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCMonth() !== mo - 1) return null
  return `${y}-${pad(mo)}-${pad(d)}`
}

/** Kod ЄДРПОУ (8), РНОКПП (10) albo ІПН (12): same cyfry. Prefiks UA jest usuwany; inne wartości zwraca jako null. */
export function normalizeNip(v: unknown): string | null {
  if (v === null || v === undefined) return null
  const s = String(v).trim().toUpperCase().replace(/^UA/, '')
  const digits = s.replace(/[\s-]/g, '')
  return /^\d+$/.test(digits) && hasTaxIdLength(digits) ? digits : null
}

/** Pusty tekst → null, przycięty i skrócony do rozsądnej długości. */
export function clean(v: unknown, max = 500): string | null {
  if (v === null || v === undefined) return null
  const s = String(v).replace(/\s+/g, ' ').trim()
  return s ? s.slice(0, max) : null
}

/** Stawka VAT jako kod aplikacji (lib/invoicing/vat.ts): „23”, „8”, „5”, „0 KR”, „zw”, „np I”, „oo”. */
export function normalizeVatRate(v: unknown): string | null {
  const s = clean(v, 20)?.toLowerCase().replace('%', '').trim()
  if (!s) return null
  if (/^(bez|без)/.test(s)) return 'bez'
  if (/^(zw|звільн)/.test(s)) return 'zw'
  if (/^np/.test(s)) return /ii|uue|art\.? ?100/.test(s) ? 'np II' : 'np I'
  if (/^oo/.test(s)) return 'oo'
  if (/wdt/.test(s)) return '0 WDT'
  if (/ex/.test(s)) return '0 EX'
  const n = parseAmount(s)
  if (n === null) return null
  const pct = n > 0 && n < 1 ? Math.round(n * 100) : n
  if (pct === 0) return '0'
  return ['20', '14', '7'].includes(String(pct)) ? String(pct) : null
}

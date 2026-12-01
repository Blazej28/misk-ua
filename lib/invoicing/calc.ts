import { getVatRate, type VatRateDef } from './vat'

/**
 * Liczenie faktury od netto lub od brutto.
 * Podatek liczony od sumy wartości w danej stawce (art. 106e ust. 10 ustawy o VAT),
 * a pozycje dostają podatek rozłożony tak, żeby sumy się zgadzały co do grosza.
 */

export type CalcFrom = 'net' | 'gross'

export interface CalcItemInput {
  quantity: number | string
  /** Cena jednostkowa: netto przy calc_from='net', brutto przy 'gross' */
  unit_price: number | string
  discount_pct?: number | string
  vat_rate: string
}

export interface CalcItemResult {
  net: number
  vat: number
  gross: number
}

export interface VatBreakdownRow {
  rate: string
  group: VatRateDef['group']
  net: number
  vat: number
  gross: number
  /** Podatek w PLN (dla faktur w walucie obcej) */
  vat_pln?: number
}

export interface CalcResult {
  items: CalcItemResult[]
  breakdown: VatBreakdownRow[]
  net_total: number
  vat_total: number
  gross_total: number
  vat_total_pln: number | null
}

export function num(v: number | string | null | undefined): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  if (!v) return 0
  const n = parseFloat(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

/** Zaokrąglenie do groszy (połówki od zera), odporne na błędy float. */
export function round2(v: number): number {
  const sign = v < 0 ? -1 : 1
  return (sign * Math.round(Math.abs(v) * 100 + 1e-9)) / 100
}

export function calcInvoice(items: CalcItemInput[], calcFrom: CalcFrom, exchangeRate?: number | null): CalcResult {
  // 1. Wartość pozycji w cenie wejściowej (netto albo brutto)
  const base = items.map(it => {
    const q = num(it.quantity)
    const p = num(it.unit_price)
    const d = Math.min(Math.max(num(it.discount_pct), 0), 100)
    return round2(q * p * (1 - d / 100))
  })

  // 2. Grupowanie po stawce
  const groups = new Map<string, number[]>()
  items.forEach((it, i) => {
    const code = getVatRate(it.vat_rate).code
    if (!groups.has(code)) groups.set(code, [])
    groups.get(code)!.push(i)
  })

  const res: CalcItemResult[] = items.map(() => ({ net: 0, vat: 0, gross: 0 }))
  const breakdown: VatBreakdownRow[] = []

  for (const [code, idx] of groups) {
    const rate = getVatRate(code)
    const p = rate.taxed ? rate.percent : 0
    const sumBase = round2(idx.reduce((s, i) => s + base[i], 0))
    let net: number, vat: number, gross: number
    if (calcFrom === 'gross') {
      gross = sumBase
      vat = round2((gross * p) / (100 + p))
      net = round2(gross - vat)
    } else {
      net = sumBase
      vat = round2((net * p) / 100)
      gross = round2(net + vat)
    }

    // Rozłożenie podatku grupy na pozycje (ostatnia pozycja wyrównuje grosze)
    let vatLeft = vat
    idx.forEach((i, k) => {
      const last = k === idx.length - 1
      let iv: number
      if (calcFrom === 'gross') {
        iv = last ? vatLeft : round2((base[i] * p) / (100 + p))
        res[i] = { gross: base[i], vat: iv, net: round2(base[i] - iv) }
      } else {
        iv = last ? vatLeft : round2((base[i] * p) / 100)
        res[i] = { net: base[i], vat: iv, gross: round2(base[i] + iv) }
      }
      vatLeft = round2(vatLeft - iv)
    })

    const row: VatBreakdownRow = { rate: code, group: rate.group, net, vat, gross }
    if (exchangeRate && exchangeRate > 0) row.vat_pln = round2(vat * exchangeRate)
    breakdown.push(row)
  }

  // Kolejność jak na fakturze: od najwyższej stawki
  const order = ['23', '22', '8', '7', '5', '4', '3', '0 KR', '0 WDT', '0 EX', 'zw', 'np I', 'np II', 'oo']
  // Stawki OSS (np. 'OSS 19') na końcu, od najwyższej
  const pos = (r: VatBreakdownRow) => (order.includes(r.rate) ? order.indexOf(r.rate) : order.length + 100 - getVatRate(r.rate).percent)
  breakdown.sort((a, b) => pos(a) - pos(b))

  const net_total = round2(breakdown.reduce((s, r) => s + r.net, 0))
  const vat_total = round2(breakdown.reduce((s, r) => s + r.vat, 0))
  const gross_total = round2(breakdown.reduce((s, r) => s + r.gross, 0))
  const vat_total_pln =
    exchangeRate && exchangeRate > 0 ? round2(breakdown.reduce((s, r) => s + (r.vat_pln ?? 0), 0)) : null

  return { items: res, breakdown, net_total, vat_total, gross_total, vat_total_pln }
}

/**
 * Faktura zaliczkowa: rozkłada otrzymaną zaliczkę brutto na stawki proporcjonalnie
 * do wartości brutto zamówienia w każdej stawce (art. 106f ust. 1 pkt 3 ustawy o VAT).
 * Ostatnia stawka wyrównuje grosze, żeby suma brutto równała się zaliczce.
 */
export function advanceBreakdown(
  order: VatBreakdownRow[],
  advanceGross: number,
  exchangeRate?: number | null,
): VatBreakdownRow[] {
  const orderGross = order.reduce((s, r) => s + r.gross, 0)
  if (!orderGross || !advanceGross) return []
  let left = round2(advanceGross)
  return order.map((r, i) => {
    const last = i === order.length - 1
    const gross = last ? left : round2((advanceGross * r.gross) / orderGross)
    left = round2(left - gross)
    const def = getVatRate(r.rate)
    const p = def.taxed ? def.percent : 0
    const vat = round2((gross * p) / (100 + p))
    const row: VatBreakdownRow = { rate: r.rate, group: r.group, net: round2(gross - vat), vat, gross }
    if (exchangeRate && exchangeRate > 0) row.vat_pln = round2(vat * exchangeRate)
    return row
  })
}

/** Różnica rozbić VAT (a − b) wg stawek, np. zamówienie minus zaliczki albo po − przed korektą. */
export function subtractBreakdown(a: VatBreakdownRow[], b: VatBreakdownRow[], withPln: boolean): VatBreakdownRow[] {
  const map = new Map<string, VatBreakdownRow>()
  for (const r of a) map.set(r.rate, { ...r })
  for (const r of b) {
    const cur = map.get(r.rate) ?? { rate: r.rate, group: r.group, net: 0, vat: 0, gross: 0, vat_pln: withPln ? 0 : undefined }
    cur.net = round2(cur.net - r.net)
    cur.vat = round2(cur.vat - r.vat)
    cur.gross = round2(cur.gross - r.gross)
    if (withPln) cur.vat_pln = round2((cur.vat_pln ?? 0) - (r.vat_pln ?? 0))
    map.set(r.rate, cur)
  }
  return [...map.values()]
}

export function sumBreakdown(rows: VatBreakdownRow[]) {
  return {
    net: round2(rows.reduce((s, r) => s + Number(r.net), 0)),
    vat: round2(rows.reduce((s, r) => s + Number(r.vat), 0)),
    gross: round2(rows.reduce((s, r) => s + Number(r.gross), 0)),
    vat_pln: round2(rows.reduce((s, r) => s + Number(r.vat_pln ?? 0), 0)),
  }
}

export function formatMoney(v: number, currency = 'PLN'): string {
  return (
    new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v) + ' ' + currency
  )
}

// ---------- Kwota słownie ----------

const ONES = ['', 'jeden', 'dwa', 'trzy', 'cztery', 'pięć', 'sześć', 'siedem', 'osiem', 'dziewięć']
const TEENS = [
  'dziesięć',
  'jedenaście',
  'dwanaście',
  'trzynaście',
  'czternaście',
  'piętnaście',
  'szesnaście',
  'siedemnaście',
  'osiemnaście',
  'dziewiętnaście',
]
const TENS = ['', '', 'dwadzieścia', 'trzydzieści', 'czterdzieści', 'pięćdziesiąt', 'sześćdziesiąt', 'siedemdziesiąt', 'osiemdziesiąt', 'dziewięćdziesiąt']
const HUNDREDS = ['', 'sto', 'dwieście', 'trzysta', 'czterysta', 'pięćset', 'sześćset', 'siedemset', 'osiemset', 'dziewięćset']
const SCALES: [string, string, string][] = [
  ['', '', ''],
  ['tysiąc', 'tysiące', 'tysięcy'],
  ['milion', 'miliony', 'milionów'],
  ['miliard', 'miliardy', 'miliardów'],
]

function plural(n: number, forms: [string, string, string]): string {
  if (n === 1) return forms[0]
  const u = n % 10
  const t = n % 100
  if (u >= 2 && u <= 4 && (t < 12 || t > 14)) return forms[1]
  return forms[2]
}

function triple(n: number): string {
  const h = Math.floor(n / 100)
  const t = Math.floor((n % 100) / 10)
  const u = n % 10
  const parts = [HUNDREDS[h]]
  if (t === 1) parts.push(TEENS[u])
  else parts.push(TENS[t], ONES[u])
  return parts.filter(Boolean).join(' ')
}

export function numberToWordsPl(n: number): string {
  n = Math.floor(Math.abs(n))
  if (n === 0) return 'zero'
  const out: string[] = []
  let scale = 0
  while (n > 0) {
    const chunk = n % 1000
    if (chunk > 0) {
      const words = scale > 0 && chunk === 1 ? '' : triple(chunk)
      const sc = scale > 0 ? plural(chunk, SCALES[scale]) : ''
      out.unshift([words, sc].filter(Boolean).join(' '))
    }
    n = Math.floor(n / 1000)
    scale++
  }
  return out.join(' ')
}

/** Np. „sto dwadzieścia trzy PLN 45/100” */
export function amountInWords(v: number, currency = 'PLN'): string {
  const abs = Math.abs(round2(v))
  const whole = Math.floor(abs)
  const cents = Math.round((abs - whole) * 100)
  return `${v < 0 ? 'minus ' : ''}${numberToWordsPl(whole)} ${currency} ${String(cents).padStart(2, '0')}/100`
}

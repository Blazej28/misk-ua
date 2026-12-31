import type { FaLine } from '@/lib/ksef/fa-xml'
import { round2 } from '@/lib/utils'

/** Pozycja faktury zakupowej z własnym projektem i kategorią (tabela invoice_line_allocations). */
export interface LineAllocation {
  line_no: number
  name: string
  quantity: string | null
  unit: string | null
  vat_rate: string | null
  net_amount: number
  gross_amount: number
  project_id: string | null
  category_id: string | null
  /** Zakres prac (invoice_scopes) */
  scope_id?: string | null
}

const toNum = (v?: string) => {
  if (v == null || v === '') return null
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
/** Stawka VAT jako ułamek (23 → 0.23); „zw”, „np”, „oo” i inne → 0. */
const rateOf = (rate?: string) => {
  const n = rate && /^\d+(?:[.,]\d+)?$/.test(rate.trim()) ? Number(rate.trim().replace(',', '.')) : 0
  return n / 100
}

/**
 * Pozycje z XML (FaWiersz) → kwoty netto i brutto każdej pozycji.
 * Grosze z zaokrągleń VAT na poziomie faktury (do 1 zł) dopisujemy do największej pozycji,
 * żeby suma pozycji równała się kwotom faktury. Gdy XML nie ma pozycji: jedna pozycja „Cała faktura”.
 */
export function linesFromFa(
  lines: FaLine[],
  totals: { net_amount: number; gross_amount: number },
): Omit<LineAllocation, 'project_id' | 'category_id'>[] {
  const out = lines.map((l, i) => {
    const r = rateOf(l.rate)
    const qty = toNum(l.qty)
    let net = toNum(l.net)
    let gross = toNum(l.gross)
    if (net == null && gross != null) net = gross / (1 + r)
    if (net == null) {
      const unitNet = toNum(l.unitNet)
      const unitGross = toNum(l.unitGross)
      if (unitNet != null) net = unitNet * (qty ?? 1)
      else if (unitGross != null) {
        gross = unitGross * (qty ?? 1)
        net = gross / (1 + r)
      }
    }
    net = round2(net ?? 0)
    gross = round2(gross ?? net * (1 + r))
    const no = Math.floor(Number(l.no))
    return {
      line_no: Number.isFinite(no) && no > 0 ? no : i + 1,
      name: (l.name || `Pozycja ${i + 1}`).slice(0, 500),
      quantity: l.qty ?? null,
      unit: l.unit ?? null,
      vat_rate: l.rate ?? null,
      net_amount: net,
      gross_amount: gross,
    }
  })
  // Numery pozycji muszą być unikalne
  const seen = new Set<number>()
  out.forEach((l, i) => {
    if (seen.has(l.line_no)) l.line_no = 10_000 + i
    seen.add(l.line_no)
  })
  if (!out.length) {
    return [
      {
        line_no: 1,
        name: 'Cała faktura',
        quantity: null,
        unit: null,
        vat_rate: null,
        net_amount: round2(Number(totals.net_amount) || 0),
        gross_amount: round2(Number(totals.gross_amount) || 0),
      },
    ]
  }
  const fix = (key: 'net_amount' | 'gross_amount', target: number) => {
    const diff = round2((Number(target) || 0) - out.reduce((s, l) => s + l[key], 0))
    if (diff === 0 || Math.abs(diff) > 1) return
    const big = out.reduce((a, b) => (Math.abs(b[key]) > Math.abs(a[key]) ? b : a))
    big[key] = round2(big[key] + diff)
  }
  fix('net_amount', totals.net_amount)
  fix('gross_amount', totals.gross_amount)
  return out
}

export interface SplitCostRow {
  invoice_id: string
  project_id: string
  net_amount: number
  gross_amount: number
  name: string
}

/** Suma pozycji jednej faktury przypisanych do tego samego projektu. */
export function groupLinesByInvoiceProject(rows: SplitCostRow[]) {
  const map = new Map<string, { invoice_id: string; project_id: string; net: number; gross: number; names: string[] }>()
  for (const r of rows) {
    const key = `${r.invoice_id}|${r.project_id}`
    let g = map.get(key)
    if (!g) map.set(key, (g = { invoice_id: r.invoice_id, project_id: r.project_id, net: 0, gross: 0, names: [] }))
    g.net = round2(g.net + (Number(r.net_amount) || 0))
    g.gross = round2(g.gross + (Number(r.gross_amount) || 0))
    g.names.push(r.name)
  }
  return [...map.values()]
}

export interface LineSummaryRow {
  /** id słownika ('' = pozycje bez przypisania) */
  id: string
  net: number
  gross: number
  count: number
}

/**
 * Podsumowanie pozycji faktury według kategorii, zakresu albo projektu:
 * suma netto i brutto oraz liczba pozycji, od największej kwoty brutto.
 */
export function summarizeLines(
  lines: Pick<LineAllocation, 'net_amount' | 'gross_amount' | 'project_id' | 'category_id' | 'scope_id'>[],
  key: 'category_id' | 'scope_id' | 'project_id',
): LineSummaryRow[] {
  const map = new Map<string, LineSummaryRow>()
  for (const l of lines) {
    const id = l[key] ?? ''
    let g = map.get(id)
    if (!g) map.set(id, (g = { id, net: 0, gross: 0, count: 0 }))
    g.net = round2(g.net + (Number(l.net_amount) || 0))
    g.gross = round2(g.gross + (Number(l.gross_amount) || 0))
    g.count++
  }
  return [...map.values()].sort((a, b) => b.gross - a.gross)
}

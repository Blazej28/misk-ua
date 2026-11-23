/**
 * Informacje podsumowujące VAT-UE i VAT-27 z ewidencji VAT oraz ulga na złe długi (VAT-ZD, art. 89a i 89b).
 * Bez importów serwerowych.
 */

import type { VatRegister } from '@/lib/jpk/vat-register'

const r2 = (n: number) => Math.round(n * 100) / 100

export interface VatUeRow {
  part: 'C' | 'D' | 'E'
  country: string
  vatId: string
  name: string
  amount: number
  triangular?: boolean
}

export const VAT_UE_PARTS: Record<VatUeRow['part'], string> = {
  C: 'C. Wewnątrzwspólnotowe dostawy towarów (WDT)',
  D: 'D. Wewnątrzwspólnotowe nabycia towarów (WNT)',
  E: 'E. Usługi świadczone dla kontrahentów z UE (art. 100 ust. 1 pkt 4)',
}

const EU = new Set(['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'EL', 'GR', 'ES', 'FI', 'FR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'RO', 'SE', 'SI', 'SK', 'XI'])

/** Rozbija numer VAT UE na kod kraju i numer (bez prefiksu). Grecja w VIES: EL. */
export function splitVatId(id: string, country: string | null): { country: string; number: string } {
  const clean = (id ?? '').replace(/[\s.-]/g, '').toUpperCase()
  const pre = clean.slice(0, 2)
  if (/^[A-Z]{2}$/.test(pre) && EU.has(pre)) return { country: pre === 'GR' ? 'EL' : pre, number: clean.slice(2) }
  const c = (country ?? '').toUpperCase()
  return { country: c === 'GR' ? 'EL' : c, number: clean }
}

/** VAT-UE: sumy per kontrahent (numer VAT) w części C (K_21) i E (K_12). WNT dodaje się ręcznie. */
export function vatUe(registers: VatRegister[]): { rows: VatUeRow[]; warnings: string[] } {
  const m = new Map<string, VatUeRow>()
  const warnings: string[] = []
  for (const reg of registers)
    for (const r of reg.sales) {
      for (const [k, part] of [['K_21', 'C'], ['K_12', 'E']] as const) {
        const v = r.k[k]
        if (!v) continue
        const { country, number } = splitVatId(r.counterparty_id, r.country)
        if (!EU.has(country) || !number || number === 'BRAK') warnings.push(`${r.doc_number}: brak numeru VAT UE kontrahenta ${r.counterparty_name}`)
        const key = `${part}|${country}|${number}`
        const row = m.get(key) ?? { part, country, vatId: number, name: r.counterparty_name, amount: 0 }
        row.amount = r2(row.amount + v)
        m.set(key, row)
      }
    }
  // w VAT-UE kwoty w pełnych złotych
  const rows = [...m.values()].map(r => ({ ...r, amount: Math.round(r.amount) })).sort((a, b) => a.part.localeCompare(b.part) || a.country.localeCompare(b.country))
  return { rows, warnings }
}

export interface Vat27Row {
  nip: string
  name: string
  goods: number
  services: number
}

/** VAT-27: sprzedaż krajowa z odwrotnym obciążeniem (P_13_10 w FA), sumy per nabywca. */
export function vat27(registers: VatRegister[]): Vat27Row[] {
  const m = new Map<string, Vat27Row>()
  for (const reg of registers)
    for (const r of reg.sales) {
      if (!r.warnings.some(w => /odwrotne obci/i.test(w))) continue
      const v = r.k.K_11 ?? 0
      if (!v) continue
      const row = m.get(r.counterparty_id) ?? { nip: r.counterparty_id, name: r.counterparty_name, goods: 0, services: 0 }
      // bez rozróżnienia w FA: przyjmujemy towary, księgowa może przenieść kwotę do usług
      row.goods = r2(row.goods + v)
      m.set(r.counterparty_id, row)
    }
  return [...m.values()].map(r => ({ ...r, goods: Math.round(r.goods), services: Math.round(r.services) }))
}

export interface BadDebtInvoice {
  id: string
  number: string
  issue_date: string
  due_date: string | null
  buyer_nip: string | null
  buyer_name: string | null
  net: number
  vat: number
  gross: number
  paid: number
}

export interface BadDebtRow extends BadDebtInvoice {
  /** dzień, w którym minęło 90 dni od terminu płatności */
  day90: string
  /** proporcja niezapłaconej części */
  share: number
  netCorr: number
  vatCorr: number
}

const addDays = (d: string, n: number) => new Date(new Date(d + 'T12:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10)

/**
 * Ulga na złe długi: faktury, dla których 90. dzień po terminie płatności przypada w miesiącu `ym` (YYYY-MM)
 * albo wcześniej (zaległe do skorygowania), nadal niezapłacone (w całości lub części) na koniec okresu,
 * i nie minęły 3 lata od końca roku wystawienia. Korekta podstawy i VAT proporcjonalnie do niezapłaconej części.
 * Warunki dotyczące nabywcy (czynny podatnik VAT, brak upadłości/likwidacji) sprawdza księgowa.
 */
export function badDebts(invoices: BadDebtInvoice[], ym: string, opts: { includeEarlier?: boolean } = {}): BadDebtRow[] {
  const [y, m] = ym.split('-').map(Number)
  const start = `${ym}-01`
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
  const out: BadDebtRow[] = []
  for (const inv of invoices) {
    if (!inv.due_date || !(inv.vat > 0) || !(inv.gross > 0)) continue
    const day90 = addDays(inv.due_date, 90)
    if (day90 > end) continue
    if (!opts.includeEarlier && day90 < start) continue
    const limit = `${Number(inv.issue_date.slice(0, 4)) + 3}-12-31`
    if (end > limit) continue
    const unpaid = r2(inv.gross - inv.paid)
    if (unpaid <= 0.004) continue
    const share = unpaid / inv.gross
    out.push({ ...inv, day90, share: Math.round(share * 10000) / 10000, netCorr: r2(inv.net * share), vatCorr: r2(inv.vat * share) })
  }
  return out.sort((a, b) => a.day90.localeCompare(b.day90))
}

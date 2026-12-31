/**
 * Informacje podsumowujące VAT-UE i VAT-27 z ewidencji VAT. Ulga na złe długi: lib/vat/bad-debts.ts.
 * Bez importów serwerowych.
 */

import type { VatRegister } from '@/lib/jpk/vat-register'
import { round2 } from '@/lib/utils'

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

const EU = new Set([
  'AT',
  'BE',
  'BG',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'EL',
  'GR',
  'ES',
  'FI',
  'FR',
  'HR',
  'HU',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
  'XI',
])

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
      for (const [k, part] of [
        ['K_21', 'C'],
        ['K_12', 'E'],
      ] as const) {
        const v = r.k[k]
        if (!v) continue
        const { country, number } = splitVatId(r.counterparty_id, r.country)
        if (!EU.has(country) || !number || number === 'BRAK')
          warnings.push(`${r.doc_number}: brak numeru VAT UE kontrahenta ${r.counterparty_name}`)
        const key = `${part}|${country}|${number}`
        const row = m.get(key) ?? { part, country, vatId: number, name: r.counterparty_name, amount: 0 }
        row.amount = round2(row.amount + v)
        m.set(key, row)
      }
    }
  // w VAT-UE kwoty w pełnych złotych
  const rows = [...m.values()]
    .map(r => ({ ...r, amount: Math.round(r.amount) }))
    .sort((a, b) => a.part.localeCompare(b.part) || a.country.localeCompare(b.country))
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
      const row = m.get(r.counterparty_id) ?? {
        nip: r.counterparty_id,
        name: r.counterparty_name,
        goods: 0,
        services: 0,
      }
      // bez rozróżnienia w FA: przyjmujemy towary, księgowa może przenieść kwotę do usług
      row.goods = round2(row.goods + v)
      m.set(r.counterparty_id, row)
    }
  return [...m.values()].map(r => ({ ...r, goods: Math.round(r.goods), services: Math.round(r.services) }))
}

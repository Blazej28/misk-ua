import { parseFaXml } from '@/lib/ksef/fa-xml'
import type { InvoiceDoc } from '@/lib/invoice-doc'
import { calcInvoice, mulRate, num, round2, type VatBreakdownRow } from '@/lib/invoicing/calc'
import { getVatRate } from '@/lib/invoicing/vat'
import { ksefXmlToCopy, KsefCopyError, type KsefCopy, type KsefCopyItem } from '@/lib/invoicing/ksef-copy'

/**
 * Korekta faktury sprzedaży pobranej z KSeF (wystawionej w innym programie): stan „przed” z XML FA(2)/FA(3).
 * Inny program mógł zaokrąglić VAT inaczej niż MiSK (np. 3,41 + 0,79 = 4,20, a 23% od 3,41 to 0,78), więc kwoty
 * „przed” bierzemy z podsumowania faktury (P_13/P_14), a nie z ponownego liczenia – korekta do zera zeruje ją co do grosza.
 */

export interface KsefCorrectionOriginal extends Omit<KsefCopy, 'items'> {
  number: string
  issue_date: string
  /** Kurs waluty z faktury (null w PLN albo gdy faktura go nie podaje) */
  fx_rate: number | null
  items: (KsefCopyItem & { gtu: string | null })[]
  /** Kwoty faktury wg stawek; bez stawki, której nie da się jednoznacznie przypisać do podsumowania */
  booked: VatBreakdownRow[]
}

const MISMATCH =
  'Pozycje tej faktury nie zgadzają się z jej podsumowaniem VAT, więc MiSK nie wystawi do niej korekty. Wystaw korektę w programie, w którym powstała faktura.'

function bookedAmounts(fa: InvoiceDoc, calc: VatBreakdownRow[], fxRate: number | null): VatBreakdownRow[] {
  const groups = Object.keys(fa.sums)
  if (!groups.length) return []
  const out: VatBreakdownRow[] = []
  for (const g of new Set(calc.map(r => r.group))) {
    const rows = calc.filter(r => r.group === g)
    const sum = fa.sums[g]
    if (!sum) throw new KsefCopyError(MISMATCH)
    const net = rows.reduce((s, r) => s + r.net, 0)
    const vat = rows.reduce((s, r) => s + r.vat, 0)
    const limit = (v: number) => 0.05 + Math.abs(v) * 0.01
    if (Math.abs(net - sum.net) > limit(sum.net) || Math.abs(vat - sum.vat) > limit(sum.vat))
      throw new KsefCopyError(MISMATCH)
    // Dwie stawki w jednym polu (np. 23% i dawne 22%): podziału nie znamy, zostaje liczenie z pozycji
    if (rows.length > 1) continue
    out.push({
      rate: rows[0].rate,
      group: rows[0].group,
      net: round2(sum.net),
      vat: round2(sum.vat),
      gross: round2(sum.net + sum.vat),
      ...(fxRate ? { vat_pln: sum.vatHome ?? mulRate(sum.vat, fxRate) } : {}),
    })
  }
  if (groups.some(g => (fa.sums[g].net || fa.sums[g].vat) && !calc.some(r => r.group === g)))
    throw new KsefCopyError(MISMATCH)
  return out
}

export function ksefXmlToCorrection(
  xml: string,
  opts: { dueDate?: string | null; exchangeRate?: number | null } = {},
): KsefCorrectionOriginal {
  const fa = parseFaXml(xml)
  const kind = (fa.kind ?? 'VAT').toUpperCase()
  if (kind.startsWith('KOR'))
    throw new KsefCopyError('To jest faktura korygująca. Korektę wystaw do faktury pierwotnej.')
  if (kind !== 'VAT' && kind !== 'UPR')
    throw new KsefCopyError(
      'Korektę faktury zaliczkowej i końcowej z KSeF wystaw w programie, w którym powstała ta faktura.',
    )
  if (!fa.number || !fa.issueDate) throw new KsefCopyError('Nie udało się odczytać faktury z KSeF')
  const copy = ksefXmlToCopy(xml, { dueDate: opts.dueDate })
  const lines = fa.lines.filter(l => !l.before)
  if (!lines.length) throw new KsefCopyError('Faktura z KSeF nie ma pozycji, więc MiSK nie wystawi do niej korekty.')
  if (lines.some(l => !(l.rate ?? '').trim()) && !fa.annotations.margin) throw new KsefCopyError(MISMATCH)

  const items = copy.items.map((it, i) => {
    const l = lines[i]
    const qty = num(l.qty)
    const total = num(copy.calc_from === 'gross' ? l.gross : l.net)
    const unit = copy.calc_from === 'gross' ? l.unitGross : l.unitNet
    // Cena po rabacie z dokładnością do 4 miejsc (jak w bazie), żeby wartość pozycji się zgadzała
    const precise = (num(l.discount) !== 0 || !unit) && total && qty > 0
    return {
      ...it,
      unit_price: precise ? String(Math.round((total / qty) * 1e4) / 1e4) : it.unit_price,
      gtu: l.gtu ?? null,
    }
  })
  const fx = copy.currency === 'PLN' ? null : (opts.exchangeRate ?? fa.fxRate) || null
  const calc = calcInvoice(items, copy.calc_from, fx).breakdown
  return {
    ...copy,
    number: fa.number,
    issue_date: fa.issueDate,
    fx_rate: fx,
    items,
    booked: bookedAmounts(fa, calc, fx),
  }
}

/** Kwoty „przed” kolejnej korekty: faktura pierwotna + wystawione korekty. `rates` = stawki pozycji pierwotnej. */
export function addCorrections(
  booked: VatBreakdownRow[],
  rates: string[],
  corrections: VatBreakdownRow[][],
): VatBreakdownRow[] {
  if (!booked.length) return []
  const map = new Map(booked.map(r => [r.rate, { ...r }]))
  const unknown = new Set(rates.map(r => getVatRate(r).code as string).filter(r => !map.has(r)))
  for (const r of corrections.flat()) {
    if (unknown.has(r.rate)) continue
    const cur = map.get(r.rate) ?? { ...r, net: 0, vat: 0, gross: 0, ...(r.vat_pln != null ? { vat_pln: 0 } : {}) }
    cur.net = round2(cur.net + Number(r.net))
    cur.vat = round2(cur.vat + Number(r.vat))
    cur.gross = round2(cur.gross + Number(r.gross))
    if (r.vat_pln != null) cur.vat_pln = round2((cur.vat_pln ?? 0) + Number(r.vat_pln))
    map.set(r.rate, cur)
  }
  return [...map.values()]
}

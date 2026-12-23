import { HOME_CURRENCY, isHomeCurrency } from '@/lib/invoicing/home-currency'
import { XMLParser } from 'fast-xml-parser'

/**
 * Podsumowanie VAT z XML e-faktury FA(2)/FA(3) pobranej z KSeF:
 * kwoty wg pól P_13_x / P_14_x (w PLN), kody GTU z pozycji, rodzaj faktury.
 */
export interface FaSummary {
  kind: string
  currency: string
  /** netto i VAT w PLN wg grup FA: '1' (23/22), '2' (8/7), '3' (5), '4' (taxi), '5' (OSS), '6_1', '6_2', '6_3', '7', '8', '9', '10', '11' */
  groups: Record<string, { net: number; vat: number }>
  gtu: string[]
  saleDate: string | null
  buyerCountry: string | null
  buyerEuCode: string | null
  buyerEuVat: string | null
  buyerOtherId: string | null
}

const parser = new XMLParser({ ignoreAttributes: true, removeNSPrefix: true, parseTagValue: false, isArray: n => n === 'FaWiersz' })
const n = (v: unknown) => {
  const x = parseFloat(String(v ?? '').replace(',', '.'))
  return Number.isFinite(x) ? x : 0
}

/**
 * @param fallbackRate kurs zapisany przy fakturze (średni NBP), gdy XML nie podaje KursWaluty
 */
export function faSummary(xml: string, fallbackRate?: number | null): FaSummary | null {
  let doc: Record<string, unknown>
  try {
    doc = parser.parse(xml)
  } catch {
    return null
  }
  const f = (doc.Faktura ?? null) as Record<string, any> | null
  const fa = f?.Fa as Record<string, any> | undefined
  if (!fa) return null
  const currency = String(fa.KodWaluty ?? HOME_CURRENCY)
  const foreign = !isHomeCurrency(currency)
  // Kurs: KursWalutyZ (zaliczki) albo z pozycji; dla stawek z podatkiem mamy P_14_xW
  const lineRate = n((fa.FaWiersz ?? [])[0]?.KursWaluty)
  const rate = foreign ? n(fa.KursWalutyZ) || lineRate || Number(fallbackRate) || 0 : 1
  const groups: FaSummary['groups'] = {}
  for (const g of ['1', '2', '3', '4']) {
    if (fa[`P_13_${g}`] === undefined) continue
    const net = n(fa[`P_13_${g}`])
    const vat = n(fa[`P_14_${g}`])
    const vatPln = foreign ? n(fa[`P_14_${g}W`]) : vat
    const r = foreign ? rate || (vat ? vatPln / vat : 0) : 1
    groups[g] = { net: round2(net * r), vat: round2(vatPln) }
  }
  for (const g of ['5', '6_1', '6_2', '6_3', '7', '8', '9', '10', '11']) {
    if (fa[`P_13_${g}`] === undefined) continue
    groups[g] = { net: round2(n(fa[`P_13_${g}`]) * (foreign ? rate : 1)), vat: g === '5' ? round2(n(fa.P_14_5)) : 0 }
  }
  const gtu = [...new Set(((fa.FaWiersz ?? []) as Record<string, unknown>[]).map(w => String(w.GTU ?? '')).filter(Boolean))]
  const p2 = (f?.Podmiot2?.DaneIdentyfikacyjne ?? {}) as Record<string, unknown>
  return {
    kind: String(fa.RodzajFaktury ?? 'VAT'),
    currency,
    groups,
    gtu,
    saleDate: fa.P_6 ? String(fa.P_6) : null,
    buyerCountry: p2.KodKraju ? String(p2.KodKraju) : null,
    buyerEuCode: p2.KodUE ? String(p2.KodUE) : null,
    buyerEuVat: p2.NrVatUE ? String(p2.NrVatUE) : null,
    buyerOtherId: p2.NrID ? String(p2.NrID) : null,
  }
}

export function round2(v: number) {
  const s = v < 0 ? -1 : 1
  return (s * Math.round(Math.abs(v) * 100 + 1e-9)) / 100
}

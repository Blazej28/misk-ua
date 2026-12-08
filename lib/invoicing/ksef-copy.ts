import { XMLParser } from 'fast-xml-parser'
import { parseFaXml, type FaLine } from '@/lib/ksef/fa-xml'
import { isVatRateCode } from '@/lib/invoicing/vat'

/**
 * „Wystaw ponownie” dla faktury sprzedaży pobranej z KSeF (wystawionej poza aplikacją):
 * z XML FA(2)/FA(3) robimy dane do nowego szkicu w edytorze faktur (nabywca, pozycje,
 * stawki VAT, płatność, waluta, uwagi). Daty, numer i kurs edytor ustawia od nowa.
 */

export interface KsefCopyItem {
  name: string
  unit: string
  quantity: string
  unit_price: string
  discount_pct: string
  vat_rate: string
}

export interface KsefCopy {
  kind: 'VAT' | 'UPR'
  issue_date: string | null
  due_date: string | null
  sale_date: string | null
  place_of_issue: string | null
  payment_method: string
  currency: string
  calc_from: 'net' | 'gross'
  buyer_id_type: 'NIP' | 'UE' | 'OTHER' | 'NONE'
  buyer_nip: string | null
  buyer_eu_code: string | null
  buyer_tax_id: string | null
  buyer_name: string | null
  buyer_address: string | null
  buyer_postal_code: string | null
  buyer_city: string | null
  buyer_country: string
  buyer_email: string | null
  exemption_type: 'ustawa' | 'dyrektywa' | 'inna'
  exemption_basis: string | null
  split_payment: boolean
  cash_method: boolean
  self_billing: boolean
  notes: string | null
  items: KsefCopyItem[]
}

export class KsefCopyError extends Error {}

const METHODS: Record<string, string> = {
  przelew: 'transfer',
  gotówka: 'cash',
  karta: 'card',
  kompensata: 'compensation',
}

/** Stawka z P_12 na kod stawki w aplikacji (FA(2) miała „0” i „np” bez dopisku). */
export function ksefRateToCode(rate: string | undefined, margin: boolean): string {
  const r = (rate ?? '').trim()
  if (!r) return margin ? 'marza' : '23'
  // FA(2) „0” = 0% kraj (przed sprawdzeniem kodów, bo „0” to też ukraińska stawka 0%)
  if (r === '0') return '0 KR'
  if (isVatRateCode(r)) return r
  if (r === 'np') return 'np I'
  if (/^\d+$/.test(r) && isVatRateCode(String(Number(r)))) return String(Number(r))
  return '23'
}

const n = (v?: string) => {
  const x = Number(String(v ?? '').replace(',', '.'))
  return Number.isFinite(x) ? x : NaN
}

/** Cena jednostkowa: z ceny pozycji, a gdy był rabat (kwotowy P_10) — z wartości pozycji / ilość. */
function linePrice(l: FaLine, mode: 'net' | 'gross'): string {
  const qty = n(l.qty)
  const unit = mode === 'net' ? n(l.unitNet) : n(l.unitGross)
  const total = mode === 'net' ? n(l.net) : n(l.gross)
  const discounted = Number.isFinite(n(l.discount)) && n(l.discount) !== 0
  if ((discounted || !Number.isFinite(unit)) && Number.isFinite(total) && qty > 0) return String(Math.round((total / qty) * 100) / 100)
  if (Number.isFinite(unit)) return String(unit)
  if (Number.isFinite(total)) return String(total)
  return '0'
}

/** „00-950 Warszawa” albo „ul. Długa 1, 00-950 Warszawa” → kod i miasto. */
export function splitAddress(a1?: string, a2?: string) {
  const postal = /(\d{2}-\d{3})\s+(.+)$/
  const m2 = (a2 ?? '').trim().match(postal)
  if (m2) return { address: (a1 ?? '').trim() || null, postal_code: m2[1], city: m2[2].trim() }
  const l1 = (a1 ?? '').trim()
  const m1 = l1.match(/^(.*?)[,\s]+(\d{2}-\d{3})\s+(.+)$/)
  if (m1) return { address: m1[1].trim() || null, postal_code: m1[2], city: m1[3].trim() }
  return { address: l1 || null, postal_code: null, city: (a2 ?? '').trim() || null }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

export function ksefXmlToCopy(xml: string, opts: { dueDate?: string | null } = {}): KsefCopy {
  const fa = parseFaXml(xml)
  const kind = (fa.kind ?? 'VAT').toUpperCase()
  if (kind.startsWith('KOR')) throw new KsefCopyError('Faktury korygującej nie wystawia się ponownie. Wybierz fakturę pierwotną.')

  // Pola, których parseFaXml nie czyta (adnotacje, nabywca z UE)
  const raw = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false, trimValues: true }).parse(xml)
  const f: Any = raw.Faktura ?? raw
  const body: Any = f.Fa ?? {}
  const ann: Any = body.Adnotacje ?? {}
  const zw: Any = ann.Zwolnienie ?? {}
  const buyerId: Any = f.Podmiot2?.DaneIdentyfikacyjne ?? {}

  const margin = String(ann.PMarzy?.P_PMarzy ?? '') === '1' || fa.vatRows.some(r => r.rate === 'marża')
  const lines = fa.lines.filter(l => !l.before)
  const calc: 'net' | 'gross' = lines.length && lines.every(l => !l.unitNet && !l.net) && lines.some(l => l.unitGross || l.gross) ? 'gross' : 'net'

  const nip = (fa.buyer.nip ?? '').replace(/\D/g, '')
  const euCode = typeof buyerId.KodUE === 'string' ? buyerId.KodUE : null
  const euNo = buyerId.NrVatUE != null ? String(buyerId.NrVatUE) : null
  const other = buyerId.NrID != null ? String(buyerId.NrID) : null
  const idType: KsefCopy['buyer_id_type'] = nip.length === 10 ? 'NIP' : euCode && euNo ? 'UE' : other ? 'OTHER' : 'NONE'
  const adr = splitAddress(fa.buyer.address1, fa.buyer.address2)

  const method = (fa.payment?.method ?? '').toLowerCase()
  const notes = (fa.footer ?? fa.notes.join('\n')).trim()

  return {
    kind: kind === 'UPR' ? 'UPR' : 'VAT',
    issue_date: fa.issueDate ?? null,
    due_date: fa.payment?.dueDates[0] ?? opts.dueDate ?? null,
    sale_date: fa.saleDate ?? null,
    place_of_issue: fa.issuePlace ?? null,
    payment_method: METHODS[method] ?? (method ? 'other' : 'transfer'),
    currency: fa.currency || 'UAH',
    calc_from: calc,
    buyer_id_type: idType,
    buyer_nip: idType === 'NIP' ? nip : null,
    buyer_eu_code: idType === 'UE' ? euCode : null,
    buyer_tax_id: idType === 'UE' ? euNo : idType === 'OTHER' ? other : null,
    buyer_name: fa.buyer.name ?? null,
    buyer_address: adr.address,
    buyer_postal_code: adr.postal_code,
    buyer_city: adr.city,
    buyer_country: fa.buyer.country || 'PL',
    buyer_email: fa.buyer.email ?? null,
    exemption_type: zw.P_19B ? 'dyrektywa' : zw.P_19C ? 'inna' : 'ustawa',
    exemption_basis: (zw.P_19A ?? zw.P_19B ?? zw.P_19C ?? null) as string | null,
    split_payment: String(ann.P_18A ?? '') === '1',
    cash_method: String(ann.P_16 ?? '') === '1',
    self_billing: String(ann.P_17 ?? '') === '1',
    notes: notes || null,
    items: lines.map(l => ({
      name: l.name,
      unit: l.unit || 'szt.',
      quantity: l.qty && Number.isFinite(n(l.qty)) ? String(n(l.qty)) : '1',
      unit_price: linePrice(l, calc),
      discount_pct: '0',
      vat_rate: ksefRateToCode(l.rate, margin),
    })),
  }
}

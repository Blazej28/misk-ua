import { normalizePhrase } from '@/lib/invoicing/offer-match'
import { linesFromFa } from '@/lib/invoicing/line-allocations-core'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { parseLeaseInvoice } from '@/lib/leases/core'
import { round2 } from '@/lib/utils'
import { findRegistrationInText, formatRegistration, normalizeRegistration } from './core'
import { guessGroup } from './costs'
import { fuelKind } from './fuel-kind'
import { vehicleCostCategory, type VatVehicle } from './vat'
import type { CarPart, CarPartCategory, CarPartKind } from './car-split'

/**
 * Koszty aut na fakturze i podpowiedź podziału jednej faktury na auta (po numerze rejestracyjnym) i resztę („grupę”).
 * Część czysta (bez bazy). Zapisany podział: lib/vehicles/car-split.ts.
 */

export const CAR_COST_KINDS = ['fuel', 'service', 'tires', 'parking', 'leasing', 'insurance', 'other'] as const
export type CarCostKind = (typeof CAR_COST_KINDS)[number]
export const CAR_COST_LABEL: Record<CarCostKind, string> = {
  fuel: 'Paliwo',
  service: 'Serwis i części',
  tires: 'Opony',
  parking: 'Parking i opłaty drogowe',
  leasing: 'Leasing lub najem',
  insurance: 'Ubezpieczenie',
  other: 'Inny koszt auta',
}

const CAR = '(samochod|pojazd|aut[aoy]\\b|autem\\b|aucie\\b)'
const LEASING = new RegExp(
  `\\bopl\\w* leasingow|\\brat[ay] leasing|czynsz leasing|(najem|najm|wynajem|dzierzaw)\\w* .*${CAR}`,
)
const INSURANCE = new RegExp(
  `autocasco|ubezpiecz\\w* .*(${CAR}|komunikac|\\boc\\b|\\bac\\b)|\\b(oc|ac|nnw)\\b.*(${CAR}|polis|skladk)|polis\\w* (oc|ac)\\b`,
)
const TIRES = /\bopon|wulkaniz|wywaz\w* kol|\bfelg/
const PARKING =
  /\bparking|\bparkow|miejsc\w* postoj|autostrad|\be ?toll|\bwiniet|oplat\w* (drogow|za przejazd|parking)|\bviatoll/
const SERVICE = new RegExp(
  `(serwis|napraw|przeglad|diagnost|wymian|mycie|sprzatanie|lakierowan|czesc\\w*|badani\\w* techn\\w*|holowan) .*${CAR}|badani\\w* techniczn|olej\\w* siln|(klock|tarcz)\\w* hamulc|filtr\\w* (oleju|paliwa|kabin)|plyn\\w* (do sprysk|hamulc|chlodnicz)|spryskiwacz|rozrzad|amortyzator|geometri\\w* (kol|zawiesz)|\\bmyjni|turbosprezar|wycieraczk\\w* (przod|tyl|samoch)|swiec\\w* (zaplon|zarow)|akumulator\\w* (samoch|rozruch)`,
)
const SKP = /stacja (kontroli|diagnost)|\bskp\b/i

/** Rodzaj kosztu auta z nazwy pozycji (null = nic nie mówi o aucie). */
export function carLineKind(name: string | null | undefined, unit?: string | null): CarCostKind | null {
  if (fuelKind(name, unit)) return 'fuel'
  const n = normalizePhrase(name ?? '')
  if (!n) return null
  if (INSURANCE.test(n)) return 'insurance'
  if (LEASING.test(n)) return 'leasing'
  if (TIRES.test(n)) return 'tires'
  if (PARKING.test(n)) return 'parking'
  if (SERVICE.test(n)) return 'service'
  return null
}

export interface CarLine {
  name: string
  net: number
  vat: number
  kind: CarCostKind | null
  /** Auto z kartoteki rozpoznane po numerze w tej pozycji */
  vehicle_id: string | null
  /** Numer rejestracyjny z tej pozycji, którego nie ma w Pojazdach */
  unknown: string | null
}

const unxml = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
/** Wartości pól bez znaczników: numer nie sklei się z nazwą sąsiedniego pola. */
const fieldsOf = (xml: string) =>
  xml
    .split(/<[^>]*>/)
    .map(x => unxml(x).trim())
    .filter(Boolean)
const tag = (xml: string, name: string) =>
  new RegExp(`<(?:\\w+:)?${name}>([^<]*)</(?:\\w+:)?${name}>`).exec(xml)?.[1] ?? null
const blocks = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'g'))].map(m => m[1])

/** „nr rej. WX 12345” – numer podany wprost jako rejestracyjny */
const PLATE_AFTER =
  /\brej(?:\.|estr\w*\.?)?\s*(?:pojazdu|auta)?\s*:?\s*([A-Z]{1,3}\s?-?[0-9][A-Z0-9]{3,5})(?![A-Z0-9])/i

/** Pozycje faktury z autem i rodzajem kosztu; pusta lista = brak albo nieczytelny XML. */
export function carLines<V extends { id: string; registration: string }>(
  xml: string | null | undefined,
  vehicles: V[],
): CarLine[] {
  if (!xml) return []
  let raw
  let lines
  try {
    raw = parseFaXml(xml).lines
    if (!raw.length) return []
    lines = linesFromFa(raw, { net_amount: 0, gross_amount: 0 })
  } catch {
    return []
  }
  const rows = blocks(xml, 'FaWiersz')
  // Opisy przypisane do numeru pozycji (DodatkowyOpis z NrWiersza): tak numer auta podają m.in. karty paliwowe
  const notes = new Map<string, string[]>()
  for (const b of blocks(xml, 'DodatkowyOpis')) {
    const no = tag(b, 'NrWiersza')
    if (!no) continue
    const text = [tag(b, 'Klucz'), tag(b, 'Wartosc')].filter(Boolean).map(x => unxml(x as string))
    notes.set(no.trim(), [...(notes.get(no.trim()) ?? []), text.join(': '), text[1] ?? ''])
  }
  return lines.map((l, i) => {
    const row = rows.length === lines.length ? rows[i] : ''
    const no = (row && tag(row, 'NrWierszaFa')) || String(raw[i].no ?? '')
    const texts = [...(row ? fieldsOf(row) : [l.name]), ...(notes.get(no.trim()) ?? [])]
    let found: V | null = null
    for (const t of texts) if ((found = findRegistrationInText(t, vehicles))) break
    const plate = found ? null : (texts.map(t => PLATE_AFTER.exec(t)?.[1]).find(Boolean) ?? null)
    const sign = raw[i].before ? -1 : 1
    return {
      name: l.name,
      net: round2(sign * l.net_amount),
      vat: round2(sign * (l.gross_amount - l.net_amount)),
      kind: carLineKind(l.name, l.unit),
      vehicle_id: found?.id ?? null,
      unknown: plate ? formatRegistration(plate) : null,
    }
  })
}

/** Rodzaj kosztu całej faktury: najdroższy rozpoznany rodzaj pozycji, potem sprzedawca. */
export function invoiceCarKind(lines: CarLine[], seller: string | null | undefined): CarCostKind | null {
  const by = new Map<CarCostKind, number>()
  for (const l of lines) if (l.kind) by.set(l.kind, (by.get(l.kind) ?? 0) + Math.abs(l.net) + 0.001)
  const top = [...by].sort((a, b) => b[1] - a[1])[0]?.[0]
  if (top) return top
  if (SKP.test(seller ?? '')) return 'service'
  const g = guessGroup(seller)
  if (g === 'tires') return 'tires'
  // Stacja, leasing i serwis po samej nazwie sprzedawcy to za mało, gdy pozycje faktury mówią o czym innym
  return null
}

// ─── Podpowiedź podziału ───────────────────────────────────────────────────────

export type SplitCar = VatVehicle & { usage_kind?: string | null }

export interface CardTx {
  tx_date: string
  vehicle_id: string | null
  amount: number | string | null
}

export interface LeaseLimit {
  /** część kosztu wg limitu 100 / 150 / 225 tys. zł do wartości auta; null = nie znamy wartości */
  ratio: number | null
  /** wartość auta z umowy (netto) */
  value: number | null
  /** leasing finansowy: auto jest środkiem trwałym, a z rat kosztem są same odsetki – bez podpowiedzi podziału */
  financial?: boolean
}

export interface SplitInput {
  net: number
  vat: number
  issue_date: string | null
  seller_name: string | null
  xml_content: string | null
  /** auto przypisane do całej faktury */
  vehicle_id: string | null
}

export interface SplitProposal {
  parts: CarPart[]
  /** skąd podział: numery w pozycjach, transakcje kart paliwowych, rata leasingu albo ubezpieczenie */
  by: 'lines' | 'cards' | 'cost'
}

export const GROUP_LABEL = 'Pozostałe auta'
export const OTHER_LABEL = 'Inne niż auto'
/** Auto prywatne przedsiębiorcy (poza majątkiem firmy): 20% wydatków (art. 23 ust. 1 pkt 46 ustawy o PIT) */
export const PRIVATE_CAR_SHARE = 0.2

/** Domyślne odliczenie i część kosztu dla auta i rodzaju wydatku. */
export function partDefaults(
  v: SplitCar | null | undefined,
  kind: CarPartKind,
  date: string | null,
  o: { pit?: boolean; lease?: LeaseLimit | null } = {},
): { category: CarPartCategory; cost_share: number | null } {
  if (kind === 'other') return { category: 'other_expenses', cost_share: null }
  const category = v ? vehicleCostCategory(v, date) : 'car_mixed'
  if (v?.vat_class === 'truck') return { category, cost_share: null }
  if (v?.usage_kind === 'private' && o.pit) return { category, cost_share: PRIVATE_CAR_SHARE }
  if (kind === 'lease') return { category, cost_share: o.lease?.ratio ?? 1 }
  if (kind === 'insurance') return { category, cost_share: 1 }
  return { category, cost_share: null }
}

/** Wyrównuje sumę części do kwot faktury (grosze z zaokrągleń, kwota bez pozycji) w części grupy albo ostatniej. */
function balance(parts: CarPart[], net: number, vat: number): CarPart[] {
  const dn = round2(net - parts.reduce((s, p) => s + p.net, 0))
  const dv = round2(vat - parts.reduce((s, p) => s + p.vat, 0))
  if (!dn && !dv) return parts
  if (Math.abs(dn) > 1 || Math.abs(dv) > 1) {
    const rest = parts.find(p => !p.vehicle_id && p.kind === 'use')
    if (rest) return parts.map(p => (p === rest ? { ...p, net: round2(p.net + dn), vat: round2(p.vat + dv) } : p))
    return [
      ...parts,
      { vehicle_id: null, label: GROUP_LABEL, kind: 'use', category: 'car_mixed', net: dn, vat: dv, cost_share: null },
    ]
  }
  const big = parts.reduce((a, b) => (Math.abs(b.net) > Math.abs(a.net) ? b : a))
  return parts.map(p => (p === big ? { ...p, net: round2(p.net + dn), vat: round2(p.vat + dv) } : p))
}

const day = (iso: string, d: number) =>
  new Date(Date.parse(`${iso}T12:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10)

/** Transakcje kart z okresu tej faktury: okres, w którym ich suma zgadza się z kwotą brutto (do 1%). */
export function cardTxForInvoice(inv: SplitInput, txs: CardTx[]): CardTx[] | null {
  const date = inv.issue_date
  const gross = round2(inv.net + inv.vat)
  if (!date || gross <= 0) return null
  const first = `${date.slice(0, 7)}-01`
  const prevEnd = day(first, -1)
  const prev = `${prevEnd.slice(0, 7)}-01`
  const from = inv.xml_content ? tag(inv.xml_content, 'P_6_Od') : null
  const to = inv.xml_content ? tag(inv.xml_content, 'P_6_Do') : null
  const windows: [string, string][] = [
    ...(from && to ? [[from, to] as [string, string]] : []),
    [prev, prevEnd],
    [first, date],
    [`${prev.slice(0, 8)}16`, prevEnd],
    [prev, `${prev.slice(0, 8)}15`],
    [first, `${first.slice(0, 8)}15`],
    [day(date, -7), date],
    [day(date, -7), day(date, -1)],
  ]
  for (const [a, b] of windows) {
    const list = txs.filter(t => t.tx_date >= a && t.tx_date <= b)
    const sum = list.reduce((s, t) => s + (Number(t.amount) || 0), 0)
    if (list.length && Math.abs(sum - gross) <= Math.max(1, gross * 0.01)) return list
  }
  return null
}

/**
 * Podział faktury na auta i resztę. null = jedno odliczenie dla całości wystarcza.
 * Kolejność: rata leasingu albo ubezpieczenie → numer rejestracyjny w pozycjach → transakcje kart paliwowych.
 */
export function proposeCarSplit(
  inv: SplitInput,
  cars: SplitCar[],
  o: { pit?: boolean; lease?: LeaseLimit | null; cards?: CardTx[] } = {},
): SplitProposal | null {
  const lines = carLines(inv.xml_content, cars)
  const kindOf = invoiceCarKind(lines, inv.seller_name)
  const assigned = inv.vehicle_id ? (cars.find(c => c.id === inv.vehicle_id) ?? null) : null
  const label = (v: SplitCar | null) => (v ? formatRegistration(v.registration) : GROUP_LABEL)
  const linePlates = lines.some(l => l.vehicle_id || l.unknown)

  // Leasing i najem: 75% nie dotyczy rat, limit wartości auta obejmuje tylko część kapitałową (art. 23 ust. 5c PIT)
  const leasing = kindOf === 'leasing' || (assigned && guessGroup(inv.seller_name) === 'leasing')
  if (leasing && new Set(lines.map(l => l.vehicle_id).filter(Boolean)).size <= 1) {
    const v = assigned ?? cars.find(c => c.id === lines.find(l => l.vehicle_id)?.vehicle_id) ?? null
    const p = parseLeaseInvoice(inv.xml_content)
    if (!v || v.vat_class === 'truck' || p.kind === 'buyout' || o.lease?.financial) return null
    const base = { vehicle_id: v.id, label: label(v) }
    if (p.kind === 'insurance' || kindOf === 'insurance')
      return {
        by: 'cost',
        parts: [
          {
            ...base,
            kind: 'insurance',
            ...partDefaults(v, 'insurance', inv.issue_date, o),
            net: inv.net,
            vat: inv.vat,
          },
        ],
      }
    const d = partDefaults(v, 'lease', inv.issue_date, o)
    const limited = d.cost_share !== null && d.cost_share < 1 && v.usage_kind !== 'private'
    if (limited && p.kind === 'installment' && p.capital !== null && p.capital > 0 && p.capital < inv.net) {
      const vat = round2((inv.vat * p.capital) / inv.net)
      return {
        by: 'cost',
        parts: [
          { ...base, kind: 'lease', ...d, net: round2(p.capital), vat },
          { ...base, kind: 'lease', ...d, cost_share: 1, net: round2(inv.net - p.capital), vat: round2(inv.vat - vat) },
        ],
      }
    }
    return { by: 'cost', parts: [{ ...base, kind: 'lease', ...d, net: inv.net, vat: inv.vat }] }
  }

  if (!linePlates && o.cards?.length && (kindOf === 'fuel' || guessGroup(inv.seller_name) === 'fuel')) {
    const txs = cardTxForInvoice(inv, o.cards)
    const by = new Map<string, number>()
    for (const t of txs ?? []) by.set(t.vehicle_id ?? '', (by.get(t.vehicle_id ?? '') ?? 0) + (Number(t.amount) || 0))
    const total = [...by.values()].reduce((s, x) => s + x, 0)
    if (by.size > 1 && total > 0) {
      const parts = [...by].map(([id, amount]): CarPart => {
        const v = cars.find(c => c.id === id) ?? null
        return {
          vehicle_id: v?.id ?? null,
          label: label(v),
          kind: 'use',
          ...partDefaults(v, 'use', inv.issue_date, o),
          net: round2((inv.net * amount) / total),
          vat: round2((inv.vat * amount) / total),
        }
      })
      return { by: 'cards', parts: balance(order(parts), inv.net, inv.vat) }
    }
  }

  if (!lines.length) return null
  const fuelInvoice = lines.some(l => l.kind === 'fuel')
  const parts = new Map<string, CarPart>()
  for (const l of lines) {
    const own = cars.find(c => c.id === l.vehicle_id) ?? null
    const kind: CarPartKind =
      l.kind === 'insurance'
        ? 'insurance'
        : l.kind === 'leasing'
          ? 'lease'
          : l.kind || own || l.unknown || (assigned && !fuelInvoice) || l.net < 0
            ? 'use'
            : 'other'
    const v = kind === 'other' ? null : (own ?? (l.unknown ? null : assigned))
    const d = partDefaults(v, kind, inv.issue_date, o)
    const name = kind === 'other' ? OTHER_LABEL : (l.unknown ?? label(v))
    const key = [v?.id ?? name, kind].join('|')
    const p = parts.get(key) ?? { vehicle_id: v?.id ?? null, label: name, kind, ...d, net: 0, vat: 0 }
    p.net = round2(p.net + l.net)
    p.vat = round2(p.vat + l.vat)
    parts.set(key, p)
  }
  // Faktura bez żadnego kosztu auta nie jest do podziału
  const list = order([...parts.values()])
  if (list.every(p => p.kind === 'other')) return null
  if (list.length === 1 && list[0].cost_share === null) return null
  return { by: list.length > 1 ? 'lines' : 'cost', parts: balance(list, inv.net, inv.vat) }
}

/** Najpierw auta (po numerze), potem grupa, na końcu pozycje inne niż auto. */
function order(parts: CarPart[]): CarPart[] {
  const rank = (p: CarPart) => (p.vehicle_id ? 0 : p.kind === 'other' ? 2 : 1)
  return parts.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label))
}

/** Numery rejestracyjne z faktury, których nie ma w Pojazdach. */
export const unknownPlates = (lines: CarLine[]): string[] => [
  ...new Set(lines.map(l => l.unknown).filter((x): x is string => !!x && !!normalizeRegistration(x))),
]

import { formatRegistration, normalizeRegistration } from './core'
import { guessGroup } from './costs'
import { fuelLines, type FuelPart } from './fuel-kind'
import { suggestVehicleBooking, vehicleCostCategory, type VatVehicle } from './vat'
import { partVatShare, readCarSplit, scaleParts, type CarPart } from './car-split'
import {
  carLines,
  invoiceCarKind,
  proposeCarSplit,
  unknownPlates,
  type CardTx,
  type CarCostKind,
  type LeaseLimit,
  type SplitProposal,
} from './car-propose'
import { taxCost } from '@/lib/closing/tax-cost'
import { deductionShare } from '@/lib/closing/tax-dates'
import { round2 } from '@/lib/utils'

/**
 * „Paliwo i koszty aut” (Faktury z KSeF, Pojazdy): faktury za paliwo, serwis, opony, parking, leasing i inne koszty aut
 * z jednego miesiąca księgowego z podpowiedzią odliczenia VAT 50% / 100% wg auta, podziałem na auta i rozliczeniem
 * miesiąca. Część czysta (bez bazy).
 */

export type FuelVehicle = VatVehicle & {
  make?: string | null
  model?: string | null
  usage_kind?: string | null
  /** liczba przejazdów w kilometrówce w tym miesiącu */
  trips?: number
}

export interface FuelSourceRow {
  id: string
  invoice_number: string | null
  seller_name: string | null
  issue_date: string | null
  net_amount: number | string | null
  vat_amount: number | string | null
  net_pln?: number | string | null
  vat_pln?: number | string | null
  currency: string | null
  vehicle_id: string | null
  xml_content: string | null
  booking_type: string | null
  booking_date?: string | null
  kpir_category: string | null
  vat_deduction: string | null
  gl_account?: string | null
  description_status?: string | null
  car_split?: unknown
  lease_id?: string | null
}

export type FuelCategory = 'car_mixed' | 'car_business' | 'no_vat_deduction'
export const FUEL_CATEGORY_SHARE: Record<FuelCategory, number> = {
  car_mixed: 0.5,
  car_business: 1,
  no_vat_deduction: 0,
}

export interface FuelInvoice {
  id: string
  invoice_number: string | null
  seller_name: string | null
  issue_date: string | null
  net: number
  vat: number
  /** Kwoty w walucie faktury – w nich zapisuje się podział na auta */
  doc_net: number
  doc_vat: number
  currency: string
  /** Rodzaj kosztu auta */
  cost: CarCostKind
  /** Rodzaje paliwa z pozycji; pusta lista = stacja paliw, ale brak pozycji (np. zakup ze zdjęcia) */
  parts: FuelPart[]
  other: { name: string; net: number }[]
  vehicle_id: string | null
  suggested: FuelCategory
  /** Auta na fakturze, gdy jest ich kilka (faktura zbiorcza) */
  plates: string[]
  /** Czeka na opis w firmie („do opisu”) */
  to_describe: boolean
  booked: boolean
  booking_date: string | null
  gl_account: string | null
  /** Odliczenie zapisane przy księgowaniu (brak = 100%) */
  booked_share: number | null
  kpir_category: string | null
  /** Podpowiedź podziału na auta (null = wystarczy jedno odliczenie) */
  proposal: SplitProposal | null
  /** Podział zapisany przy księgowaniu */
  split: CarPart[] | null
  /** Numery rejestracyjne z faktury, których nie ma w Pojazdach */
  unknown: string[]
  /** Leasing: część kosztu wg limitu wartości auta (null = nie znamy wartości auta albo umowy) */
  lease_ratio: number | null
}

export interface CarContext {
  /** firma na PIT (auto prywatne przedsiębiorcy: 20% kosztu) */
  pit?: boolean
  cards?: CardTx[]
  /** limity umów leasingu po id umowy i po id auta */
  leases?: Map<string, LeaseLimit>
}

const num = (v: unknown) => round2(Number(v ?? 0) || 0)
/** Stacja kontroli pojazdów to przegląd, nie paliwo */
const NOT_STATION = /stacja (kontroli|diagnost)|\bskp\b/i

/** Zakup samego auta albo wykup z leasingu to środek trwały, a nie koszt eksploatacji */
const ASSET_AMOUNT = 10_000

/** Faktura za paliwo albo inny koszt auta (null = nie dotyczy auta). */
export function toFuelInvoice(r: FuelSourceRow, vehicles: FuelVehicle[], ctx: CarContext = {}): FuelInvoice | null {
  const lines = fuelLines(r.xml_content)
  const station = guessGroup(r.seller_name) === 'fuel' && !NOT_STATION.test(r.seller_name ?? '')
  const fuel = lines ? lines.parts.length > 0 : station
  const all = carLines(r.xml_content, vehicles)
  const s = suggestVehicleBooking(r, vehicles)
  const split = r.booking_type === 'cost' ? readCarSplit(r.car_split) : null
  const kind = invoiceCarKind(all, r.seller_name)
  // Środek trwały ma własną ewidencję; faktura bez paliwa wchodzi, gdy pozycja albo auto mówi, że to koszt auta
  if (!fuel && r.kpir_category === 'fixed_asset') return null
  // Numer własnego auta tylko w uwagach (np. odbiór towaru) to jeszcze nie koszt auta
  const known =
    !!r.vehicle_id ||
    all.some(l => l.vehicle_id || l.unknown) ||
    (!!s?.vehicle_id && sellerKind(r.seller_name) !== 'other')
  if (!fuel && !split && !known && (!kind || kind === 'leasing')) return null
  const cost: CarCostKind = fuel ? 'fuel' : (kind ?? sellerKind(r.seller_name))
  const pln = (r.currency ?? 'UAH') === 'UAH'
  const hay = normalizeRegistration(r.xml_content)
  const plates = hay
    ? vehicles.filter(v => {
        const reg = normalizeRegistration(v.registration)
        return reg.length >= 4 && hay.includes(reg)
      })
    : []
  const booked = r.booking_type === 'cost'
  const lease = ctx.leases?.get(r.lease_id ?? '') ?? ctx.leases?.get(s?.vehicle_id ?? '') ?? null
  const doc = { net: num(r.net_amount), vat: num(r.vat_amount) }
  return {
    id: r.id,
    invoice_number: r.invoice_number,
    seller_name: r.seller_name,
    issue_date: r.issue_date,
    net: num(pln ? r.net_amount : (r.net_pln ?? r.net_amount)),
    vat: num(pln ? r.vat_amount : (r.vat_pln ?? r.vat_amount)),
    doc_net: doc.net,
    doc_vat: doc.vat,
    currency: r.currency ?? 'UAH',
    cost,
    parts: lines?.parts ?? [],
    other: lines?.other ?? [],
    vehicle_id: s?.vehicle_id ?? null,
    suggested: s?.category ?? 'car_mixed',
    plates: plates.length > 1 ? plates.map(v => formatRegistration(v.registration)) : [],
    to_describe: r.description_status === 'to_describe',
    booked,
    booking_date: r.booking_date ?? null,
    gl_account: r.gl_account ?? null,
    booked_share: booked ? (r.vat_deduction === '0' ? 0 : r.vat_deduction === '50' ? 0.5 : 1) : null,
    kpir_category: r.kpir_category,
    proposal: proposeCarSplit(
      {
        ...doc,
        issue_date: r.issue_date,
        seller_name: r.seller_name,
        xml_content: r.xml_content,
        vehicle_id: r.vehicle_id ?? (all.some(l => l.vehicle_id) ? null : (s?.vehicle_id ?? null)),
      },
      vehicles,
      { pit: ctx.pit, lease, cards: ctx.cards },
    ),
    split,
    unknown: unknownPlates(all),
    lease_ratio: lease?.ratio ?? null,
  }
}

function sellerKind(seller: string | null): CarCostKind {
  const g = guessGroup(seller)
  return g === 'other' || g === 'fuel' ? 'other' : g
}

/** Podpowiedź po zmianie auta w oknie: bez auta ostrożnie 50%. */
export function categoryForVehicle(v: FuelVehicle | null | undefined, issueDate: string | null): FuelCategory {
  return v ? vehicleCostCategory(v, issueDate) : 'car_mixed'
}

export type FuelNote =
  | 'no_lines'
  | 'no_vehicle'
  | 'no_trips'
  | 'other_lines'
  | 'many_cars'
  | 'private_car'
  | 'booked_other'
  | 'bulk'
  | 'to_describe'
  | 'unknown_plate'
  | 'split_other'
  | 'split_group'
  | 'lease_limit'
  | 'lease_75'
  | 'insurance'
  | 'maybe_asset'

/** Na co zwrócić uwagę przy tej fakturze i tym wyborze auta, odliczenia albo podziału. */
export function fuelNotes(
  inv: FuelInvoice,
  v: FuelVehicle | null | undefined,
  chosen: FuelCategory,
  split: CarPart[] | null = null,
  vehicles: FuelVehicle[] = [],
): FuelNote[] {
  const out: FuelNote[] = []
  const fuel = inv.cost === 'fuel'
  if (inv.to_describe) out.push('to_describe')
  if (fuel && !inv.parts.length) out.push('no_lines')
  if (inv.unknown.length) out.push('unknown_plate')
  if (!split && inv.plates.length) out.push('many_cars')
  if (split) {
    if (split.some(p => !p.vehicle_id && p.kind !== 'other')) out.push('split_group')
  } else if (!v && !inv.plates.length) out.push('no_vehicle')
  const byId = (id: string | null) => vehicles.find(x => x.id === id)
  if (split ? split.some(p => byId(p.vehicle_id)?.usage_kind === 'private') : v?.usage_kind === 'private')
    out.push('private_car')
  // 100% przy aucie osobowym wymaga kilometrówki (ewidencji przebiegu dla VAT, art. 86a ust. 4 i 6–8 ustawy o VAT)
  const noTrips = (x: FuelVehicle | null | undefined, c: string) =>
    !!x && x.vat_class !== 'truck' && c === 'car_business' && !x.trips
  if (split ? split.some(p => noTrips(byId(p.vehicle_id), p.category)) : noTrips(v, chosen)) out.push('no_trips')
  if (split) {
    if (split.some(p => p.kind === 'other' && p.net !== 0)) out.push('split_other')
    if (split.some(p => p.kind === 'insurance')) out.push('insurance')
  } else if (fuel && inv.other.some(o => o.net !== 0)) out.push('other_lines')
  if (inv.cost === 'leasing') {
    if (inv.lease_ratio === null && v?.vat_class !== 'truck') out.push('lease_limit')
    if (!split && chosen === 'car_mixed') out.push('lease_75')
  }
  if (!fuel && inv.cost !== 'leasing' && inv.net >= ASSET_AMOUNT) out.push('maybe_asset')
  if (inv.parts.some(p => p.liters > 1000)) out.push('bulk')
  if (inv.booked && !split && (inv.split || inv.booked_share !== FUEL_CATEGORY_SHARE[chosen])) out.push('booked_other')
  if (inv.booked && split && JSON.stringify(split) !== JSON.stringify(inv.split)) out.push('booked_other')
  return out
}

/** Domyślnie zaznaczone są tylko faktury bez wątpliwości: znane auto, odczytane paliwo, nic do sprawdzenia. */
export const fuelPreselected = (
  inv: FuelInvoice,
  v: FuelVehicle | null | undefined,
  vehicles: FuelVehicle[] = [],
): boolean => {
  const split = inv.proposal?.parts ?? null
  return !inv.booked && (!!split || !!v) && fuelNotes(inv, v, inv.suggested, split, vehicles).length === 0
}

/** Suma litrów, netto i VAT wg rodzaju paliwa. */
export function fuelTotals(list: FuelInvoice[]): FuelPart[] {
  const m = new Map<string, FuelPart>()
  for (const p of list.flatMap(i => i.parts)) {
    const t = m.get(p.kind) ?? { kind: p.kind, liters: 0, net: 0, vat: 0 }
    m.set(p.kind, {
      kind: p.kind,
      liters: round2(t.liters + p.liters),
      net: round2(t.net + p.net),
      vat: round2(t.vat + p.vat),
    })
  }
  return [...m.values()].sort((a, b) => b.net - a.net)
}

// ─── Rozliczenie aut w miesiącu (Pojazdy) ─────────────────────────────────────

export interface CarSettlementRow {
  vehicle_id: string | null
  label: string
  by: Partial<Record<CarCostKind, number>>
  net: number
  vat: number
  deducted: number
  cost: number
  /** odliczenia użyte przy tym aucie, np. [0.5, 1] */
  shares: number[]
  /** Auto osobowe z odliczeniem 100%, a w miesiącu nie ma przejazdów w kilometrówce */
  noTrips: boolean
}

/** Zaksięgowane koszty aut z miesiąca: netto, VAT, VAT odliczony i koszt podatkowy dla każdego auta i dla grupy. */
export function carSettlement(list: FuelInvoice[], vehicles: FuelVehicle[], vatPayer: boolean): CarSettlementRow[] {
  const rows = new Map<string, CarSettlementRow>()
  const add = (
    id: string | null,
    kind: CarCostKind,
    x: { net: number; vat: number; deducted: number; cost: number },
    share: number,
  ) => {
    const v = vehicles.find(c => c.id === id)
    const key = v?.id ?? ''
    const r = rows.get(key) ?? {
      vehicle_id: v?.id ?? null,
      label: v ? formatRegistration(v.registration) : '',
      by: {},
      net: 0,
      vat: 0,
      deducted: 0,
      cost: 0,
      shares: [],
      noTrips: false,
    }
    r.by[kind] = round2((r.by[kind] ?? 0) + x.net)
    r.net = round2(r.net + x.net)
    r.vat = round2(r.vat + x.vat)
    r.deducted = round2(r.deducted + x.deducted)
    r.cost = round2(r.cost + x.cost)
    if (x.vat && !r.shares.includes(share)) r.shares = [...r.shares, share].sort()
    if (v && v.vat_class !== 'truck' && share === 1 && x.vat && !v.trips) r.noTrips = true
    rows.set(key, r)
  }
  for (const inv of list) {
    if (!inv.booked) continue
    if (inv.split) {
      for (const x of scaleParts(inv.split, inv.net, inv.vat, vatPayer))
        if (x.part.kind !== 'other') add(x.part.vehicle_id, inv.cost, x, vatPayer ? partVatShare(x.part) : 0)
      continue
    }
    const share = vatPayer ? deductionShare(inv.booked_share === null ? null : String(inv.booked_share * 100)) : 0
    const cost = taxCost(
      {
        net: inv.net,
        vat: inv.vat,
        category: inv.kpir_category,
        deduction: String((inv.booked_share ?? 1) * 100),
      },
      vatPayer,
    )
    add(inv.vehicle_id, inv.cost, { net: inv.net, vat: inv.vat, deducted: round2(inv.vat * share), cost }, share)
  }
  return [...rows.values()].sort(
    (a, b) => Number(!a.vehicle_id) - Number(!b.vehicle_id) || a.label.localeCompare(b.label),
  )
}

/** VAT do odliczenia przy podziale (podsumowanie okna). */
export const splitDeducted = (parts: CarPart[], net: number, vat: number): number =>
  round2(scaleParts(parts, net, vat).reduce((s, x) => s + x.deducted, 0))

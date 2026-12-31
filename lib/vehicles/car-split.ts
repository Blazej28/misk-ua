import { round2 } from '@/lib/utils'

/**
 * Podział jednej faktury zakupu na auta i na resztę („grupę”), kolumna ksef_imported_invoices.car_split (skrypt 518).
 * Każda część ma własne odliczenie VAT i własną część kosztu podatkowego:
 * – VAT: auto osobowe także prywatnie 50%, auto z VAT-26 i kilometrówką albo ciężarowe 100% (art. 86a ustawy o VAT),
 * – koszt eksploatacji auta także prywatnie: 75% (art. 23 ust. 1 pkt 46a PIT, art. 16 ust. 1 pkt 51 CIT),
 *   auto prywatne przedsiębiorcy: 20% (art. 23 ust. 1 pkt 46 PIT),
 * – leasing i najem: bez 75%, ale część kapitałowa w proporcji limitu do wartości auta (pkt 47a / 49a),
 * – ubezpieczenie: OC i NNW w całości, AC w proporcji 150 000 zł do wartości auta (pkt 47 / 49),
 * – koszt liczy się od netto i nieodliczonego VAT (art. 23 ust. 5a PIT, art. 16 ust. 5a CIT).
 * Jeden moduł dla rejestru VAT, JPK, KPiR, ksiąg i zamknięcia miesiąca, żeby każde miejsce liczyło tak samo.
 */

export const CAR_PART_KINDS = ['use', 'lease', 'insurance', 'other'] as const
export type CarPartKind = (typeof CAR_PART_KINDS)[number]
export const CAR_PART_KIND_LABEL: Record<CarPartKind, string> = {
  use: 'Paliwo, serwis, eksploatacja',
  lease: 'Leasing lub najem auta',
  insurance: 'Ubezpieczenie auta',
  other: 'Nie dotyczy auta',
}

export const CAR_PART_CATEGORIES = [
  'car_mixed',
  'car_business',
  'no_vat_deduction',
  'other_expenses',
  'goods',
  'not_tax_cost',
] as const
export type CarPartCategory = (typeof CAR_PART_CATEGORIES)[number]

export interface CarPart {
  /** null = reszta faktury bez konkretnego auta (grupa) */
  vehicle_id: string | null
  /** numer rejestracyjny w chwili podziału albo nazwa grupy */
  label: string
  kind: CarPartKind
  category: CarPartCategory
  /** w walucie faktury */
  net: number
  vat: number
  /** część wydatku w kosztach podatkowych 0–1; null = wg kategorii (auto także prywatnie 75%, reszta 100%) */
  cost_share: number | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const finite = (v: unknown): number | null => {
  const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(x) ? x : null
}

/** Podział z bazy albo z żądania; null = brak podziału albo nieprawidłowe dane. */
export function readCarSplit(raw: unknown): CarPart[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > 100) return null
  const out: CarPart[] = []
  for (const x of raw as Record<string, unknown>[]) {
    if (!x || typeof x !== 'object') return null
    const net = finite(x.net)
    const vat = finite(x.vat)
    const share = x.cost_share == null ? null : finite(x.cost_share)
    if (net === null || vat === null) return null
    if (x.cost_share != null && (share === null || share < 0 || share > 1)) return null
    if (!(CAR_PART_CATEGORIES as readonly unknown[]).includes(x.category)) return null
    if (!(CAR_PART_KINDS as readonly unknown[]).includes(x.kind)) return null
    if (x.vehicle_id != null && !(typeof x.vehicle_id === 'string' && UUID.test(x.vehicle_id))) return null
    out.push({
      vehicle_id: (x.vehicle_id as string | null | undefined) ?? null,
      label: String(x.label ?? '')
        .trim()
        .slice(0, 80),
      kind: x.kind as CarPartKind,
      category: x.category as CarPartCategory,
      net: round2(net),
      vat: round2(vat),
      cost_share: share,
    })
  }
  return out
}

/** Różnica między fakturą a sumą części (0 = podział się zgadza). */
export function splitDifference(parts: CarPart[], net: number, vat: number): { net: number; vat: number } {
  return {
    net: round2(net - parts.reduce((s, p) => s + p.net, 0)),
    vat: round2(vat - parts.reduce((s, p) => s + p.vat, 0)),
  }
}

export const partVatShare = (p: Pick<CarPart, 'category'>): number =>
  p.category === 'no_vat_deduction' ? 0 : p.category === 'car_mixed' ? 0.5 : 1

export const partCostShare = (p: Pick<CarPart, 'category' | 'cost_share'>): number =>
  p.category === 'not_tax_cost' ? 0 : (p.cost_share ?? (p.category === 'car_mixed' ? 0.75 : 1))

export interface ScaledPart {
  part: CarPart
  net: number
  vat: number
  /** VAT do odliczenia */
  deducted: number
  /** Koszt podatkowy: netto i nieodliczony VAT razy część w kosztach */
  cost: number
}

/** Kwoty części przeliczone na podane sumy (np. PLN z faktury walutowej); reszta z zaokrągleń w ostatniej części. */
export function scaleParts(parts: CarPart[], net: number, vat: number, vatPayer = true): ScaledPart[] {
  const sumNet = parts.reduce((s, p) => s + p.net, 0)
  const sumVat = parts.reduce((s, p) => s + p.vat, 0)
  const total = { net: 0, vat: 0 }
  // Faktura bez VAT, a kwota VAT jest (samonaliczenie): VAT rozkłada się jak netto
  const byNet = Math.abs(sumVat) < 0.005
  // Kwoty bez przeliczenia, także korekta zamieniająca auto (−100 i +100, razem 0)
  if (Math.abs(sumNet - net) < 0.005 && Math.abs(sumVat - vat) < 0.005)
    return parts.map(part => {
      const deducted = vatPayer ? round2(part.vat * partVatShare(part)) : 0
      return {
        part,
        net: part.net,
        vat: part.vat,
        deducted,
        cost: round2((part.net + part.vat - deducted) * partCostShare(part)),
      }
    })
  return parts.map((part, i) => {
    const last = i === parts.length - 1
    const n = last ? round2(net - total.net) : round2(sumNet ? (net * part.net) / sumNet : 0)
    const ratio = byNet ? (sumNet ? part.net / sumNet : 0) : part.vat / sumVat
    const v = last ? round2(vat - total.vat) : round2(vat * ratio)
    total.net += n
    total.vat += v
    const deducted = vatPayer ? round2(v * partVatShare(part)) : 0
    return { part, net: n, vat: v, deducted, cost: round2((n + v - deducted) * partCostShare(part)) }
  })
}

const sum = (list: number[]) => round2(list.reduce((s, x) => s + x, 0))

/** VAT do odliczenia i netto zakupów z prawem do odliczenia (K_42, K_43) z podzielonej faktury. */
export function splitVat(parts: CarPart[], net: number, vat: number): { net: number; vat: number } {
  const rows = scaleParts(parts, net, vat).filter(r => partVatShare(r.part) > 0)
  return { net: sum(rows.map(r => r.net)), vat: sum(rows.map(r => r.deducted)) }
}

/** Koszt podatkowy z podzielonej faktury. */
export const splitCost = (parts: CarPart[], net: number, vat: number, vatPayer: boolean): number =>
  sum(scaleParts(parts, net, vat, vatPayer).map(r => r.cost))

/**
 * Kategoria i odliczenie zapisywane na całej fakturze obok podziału: „0” tylko, gdy żadna część nie odlicza VAT
 * (taka faktura nie wchodzi do ewidencji VAT), „100”, gdy odliczają wszystkie, inaczej „50”.
 */
export function splitHeader(parts: CarPart[]): {
  kpir_category: CarPartCategory
  vat_deduction: '100' | '50' | '0'
  vehicle_id: string | null
} {
  const cats = new Set(parts.map(p => p.category))
  const shares = new Set(parts.map(partVatShare))
  const cars = new Set(parts.map(p => p.vehicle_id))
  return {
    kpir_category: cats.size === 1 ? [...cats][0] : 'car_mixed',
    vat_deduction: shares.size === 1 ? (String([...shares][0] * 100) as '100' | '50' | '0') : '50',
    vehicle_id: cars.size === 1 ? [...cars][0] : null,
  }
}

/** „50% VAT, 75% koszt” */
export const partShareText = (p: Pick<CarPart, 'category' | 'cost_share'>): string =>
  `${Math.round(partVatShare(p) * 100)}% VAT, ${Math.round(partCostShare(p) * 1000) / 10}% kosztu`

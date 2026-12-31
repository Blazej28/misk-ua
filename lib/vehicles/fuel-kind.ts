import { normalizePhrase } from '@/lib/invoicing/offer-match'
import { parseFaXml } from '@/lib/ksef/fa-xml'
import { linesFromFa } from '@/lib/invoicing/line-allocations-core'
import { round2 } from '@/lib/utils'

/**
 * Rodzaj paliwa z nazwy pozycji faktury: benzyna, diesel, LPG, CNG, AdBlue.
 * Wszystkie (także AdBlue, który jest płynem eksploatacyjnym) mają to samo odliczenie VAT co auto: 50% przy użytku
 * mieszanym, 100% przy aucie tylko firmowym (art. 86a ust. 1–3 ustawy o VAT). Rozdzielamy je do kontroli i zestawień.
 */
export const FUEL_KINDS = ['petrol', 'diesel', 'lpg', 'cng', 'adblue'] as const
export type FuelKind = (typeof FUEL_KINDS)[number]
export const FUEL_KIND_LABEL: Record<FuelKind, string> = {
  petrol: 'Benzyna',
  diesel: 'Diesel',
  lpg: 'LPG (gaz)',
  cng: 'CNG',
  adblue: 'AdBlue',
}

/** Części, akcesoria, usługi i paliwa nie do aut, które mają w nazwie słowo „paliwo”, „diesel” itd. */
const NOT_FUEL =
  /\b(filtr|pomp|czujnik|przewod|waz\b|weza|korek|korki|wlew|zbiornik|kanister|karnister|wtrysk|dodatek|dodatk|uszlachetniacz|depresator|czyszcz|kart[ay]\b|butl|opalow|(?<!benzyn\w{0,3} )silnikow|smar|serwis|napraw|wymian|montaz|instalacj|przeglad|homologacj|legalizacj|wynajem|najem|transport|dostaw|oplat|prowizj|kurs\b|spodni|jeans|dzins|akumulator|rozrusznik|lejek|pistolet|regenerac|czesc|uszczelk|swiec|zawor|reduktor|butelk|przekladn|ekstrakcyj|lakow\w*|grzewcz|maszyn|kopark|agregat|kosiar|ciagnik|buty|obuwie)/
const ADBLUE = /\bad ?blue|\bnoxy\b|\baus ?32\b|\broztwor\w* mocznik/
const LPG = /\blpg\b|\bautogaz|\bgaz (plynny|propan butan|do pojazd|samochod)|\bgaz skroplony/
const CNG = /\bcng\b|\blng\b|\bgaz ziemny sprezony|\bsprezony gaz ziemny/
const DIESEL = /diesel|\bdisel|\bolej\w* naped|\bon\b|\bhvo ?100\b|\bb ?7\b.*\bnaped/
const PETROL =
  /\bbenzyn|\betylin|\bpb ?9[58]|\beurosuper|\bbezolowiow|\be ?(5|10) ?9[58]\b|\b9[58] ?e ?(5|10)\b|\bv ?power racing|\b(verva|efecta|ultimate|miles\w*|fuelsave|fuel save|v ?power|bp|orlen|lotos|moya|bezol\w*) ?(9[58]|100)\b/
/** Nazwy handlowe z pospolitym słowem („Dynamic 95”, „Kawa Premium 100”): paliwo tylko przy litrach w jednostce */
const PETROL_LITRES = /\b(dynamic|active|activ|plus|premium|super|b) ?(9[58]|100)\b/

const LITRE = /^(l|lt|ltr|litr\w*|dm3|m3|kg)$/

export function fuelKind(name: string | null | undefined, unit?: string | null): FuelKind | null {
  const n = normalizePhrase(name ?? '')
  if (!n || NOT_FUEL.test(n)) return null
  if (ADBLUE.test(n)) return 'adblue'
  if (LPG.test(n)) return 'lpg'
  if (CNG.test(n)) return 'cng'
  const u = normalizePhrase(unit ?? '')
  const litres = u !== 'kg' && LITRE.test(u)
  if ((PETROL.test(n) || (litres && PETROL_LITRES.test(n))) && !/diesel/.test(n)) return 'petrol'
  // Samo „ON” to za mało (np. „add on”): litry w jednostce albo „ON” na początku nazwy
  if (DIESEL.test(n)) {
    const onlyOn = !/diesel|disel|naped|hvo/.test(n)
    if (!onlyOn || /^(on\b|paliwo on\b|verva on\b|efecta on\b)/.test(n) || LITRE.test(normalizePhrase(unit ?? '')))
      return 'diesel'
  }
  return null
}

export interface FuelPart {
  kind: FuelKind
  liters: number
  net: number
  vat: number
}
export interface FuelLines {
  parts: FuelPart[]
  /** Pozycje, które nie są paliwem (np. kawa, myjnia) */
  other: { name: string; net: number }[]
}

const litersOf = (v: string | null | undefined, unit: string | null | undefined): number => {
  const u = normalizePhrase(unit ?? '')
  const q = Number(
    String(v ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  )
  if (!Number.isFinite(q)) return 0
  if (u === 'm3') return q * 1000
  return /^(l|lt|ltr|litr\w*|dm3)$/.test(u) ? q : 0
}

/** Pozycje faktury z XML podzielone na rodzaje paliwa i resztę (null = brak albo nieczytelny XML). */
export function fuelLines(xml: string | null | undefined): FuelLines | null {
  if (!xml) return null
  let lines
  let before: boolean[]
  try {
    const raw = parseFaXml(xml).lines
    if (!raw.length) return null
    before = raw.map(l => !!l.before)
    lines = linesFromFa(raw, { net_amount: 0, gross_amount: 0 })
  } catch {
    return null
  }
  const parts = new Map<FuelKind, FuelPart>()
  const other: FuelLines['other'] = []
  for (const [i, l] of lines.entries()) {
    // Korekta: wiersz „stan przed” odejmujemy, zostaje sama zmiana
    const sign = before[i] ? -1 : 1
    const kind = fuelKind(l.name, l.unit)
    if (!kind) {
      other.push({ name: l.name, net: round2(sign * l.net_amount) })
      continue
    }
    const p = parts.get(kind) ?? { kind, liters: 0, net: 0, vat: 0 }
    p.liters = round2(p.liters + sign * (kind === 'cng' ? 0 : litersOf(l.quantity, l.unit)))
    p.net = round2(p.net + sign * l.net_amount)
    p.vat = round2(p.vat + sign * (l.gross_amount - l.net_amount))
    parts.set(kind, p)
  }
  return { parts: FUEL_KINDS.flatMap(k => parts.get(k) ?? []), other }
}

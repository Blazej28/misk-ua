import type { Cell } from '@/lib/import/tabular'
import { normHeader } from '@/lib/import/tabular'
import { clean, parseAmount, parseDate } from '@/lib/import/text'
import { normalizeRegistration } from '@/lib/vehicles/core'
import { round2 } from '@/lib/utils'

/**
 * Karty paliwowe – część czysta: odczyt zestawienia transakcji od operatora karty (Orlen, Shell, BP, Circle K, DKV…).
 * Każdy operator ma inne nazwy kolumn, więc rozpoznajemy je po słowach, a użytkownik może je poprawić na ekranie.
 */

export const MODULE_KEY = 'fuel_cards' as const

export const FIELDS = [
  'date',
  'time',
  'card',
  'registration',
  'driver',
  'product',
  'liters',
  'amount',
  'currency',
  'odometer',
  'station',
  'receipt',
] as const
export type FuelField = (typeof FIELDS)[number]
export const FIELD_LABEL: Record<FuelField, string> = {
  date: 'Data',
  time: 'Godzina',
  card: 'Numer karty',
  registration: 'Numer rejestracyjny',
  driver: 'Kierowca',
  product: 'Produkt',
  liters: 'Ilość (litry)',
  amount: 'Kwota brutto',
  currency: 'Waluta',
  odometer: 'Stan licznika',
  station: 'Stacja',
  receipt: 'Numer dowodu / transakcji',
}
export type Mapping = Partial<Record<FuelField, number>>

/** Nazwy kolumn (bez spacji i polskich znaków), od najpewniejszej. Dopasowanie: równa, potem zaczyna się od. */
const NAMES: Record<FuelField, string[]> = {
  date: [
    'datatransakcji',
    'datatankowania',
    'datasprzedazy',
    'dataigodzina',
    'data',
    'transactiondate',
    'lieferdatum',
    'leistungsdatum',
    'datum',
    'date',
  ],
  time: ['godzinatransakcji', 'godzina', 'czastransakcji', 'czas', 'transactiontime', 'uhrzeit', 'zeit', 'time'],
  card: ['numerkarty', 'nrkarty', 'kartanr', 'cardnumber', 'cardno', 'kartennummer', 'karta', 'karte', 'card'],
  registration: [
    'numerrejestracyjny',
    'nrrejestracyjny',
    'nrrej',
    'rejestracja',
    'licenseplate',
    'licenceplate',
    'platenumber',
    'kennzeichen',
    'kfzkennzeichen',
    'pojazd',
    'samochod',
    'vehicle',
  ],
  driver: ['kierowca', 'uzytkownikkarty', 'posiadaczkarty', 'nazwakierowcy', 'driver', 'fahrer'],
  product: [
    'nazwaproduktu',
    'produkt',
    'nazwatowaru',
    'towar',
    'rodzajpaliwa',
    'productname',
    'product',
    'warenart',
    'artykul',
    'usluga',
  ],
  liters: [
    'iloscl',
    'ilosclitrow',
    'ilosc',
    'litry',
    'liczbalitrow',
    'wolumen',
    'quantity',
    'volume',
    'menge',
    'liter',
  ],
  amount: [
    'wartoscbruttoporabacie',
    'kwotabruttoporabacie',
    'wartoscbrutto',
    'kwotabrutto',
    'bruttoporabacie',
    'grossamount',
    'grossvalue',
    'totalgross',
    'bruttobetrag',
    'betragbrutto',
    'bruttowert',
    'brutto',
    'gross',
    'dozaplaty',
    'wartosc',
    'kwota',
    'amount',
  ],
  currency: ['waluta', 'currency', 'wahrung', 'waehrung'],
  odometer: ['stanlicznika', 'przebieg', 'licznik', 'odometer', 'mileage', 'kilometerstand', 'kmstand', 'km'],
  station: [
    'nazwastacji',
    'stacjapaliw',
    'stacja',
    'punktsprzedazy',
    'miejscetransakcji',
    'station',
    'tankstelle',
    'miejsce',
    'adres',
  ],
  receipt: [
    'numerdowodu',
    'nrdowodu',
    'numertransakcji',
    'nrtransakcji',
    'idtransakcji',
    'transactionid',
    'numerparagonu',
    'nrparagonu',
    'paragon',
    'nrwz',
    'receipt',
    'belegnummer',
  ],
}
/** Kolumny, których nazwa zaczyna się podobnie, ale znaczy co innego (np. „Kwota netto”, „Data ważności karty”). */
const NOT: Partial<Record<FuelField, RegExp>> = {
  amount: /netto|net$|vat|rabat|jedn|cena/,
  date: /waznosc|faktur|wystawienia|platnosc/,
  liters: /cena|jedn/,
  card: /waznosc|rodzaj|typ|status/,
  product: /kod|code|grupa|vat/,
  station: /kod|kraj|nr|numer/,
}

export function mapHeaders(headers: Cell[]): Mapping {
  const h = headers.map(normHeader)
  const out: Mapping = {}
  const used = new Set<number>()
  for (const f of FIELDS) {
    const ok = (i: number) => !!h[i] && !used.has(i) && !NOT[f]?.test(h[i])
    let hit = -1
    for (const exact of [true, false])
      for (const n of NAMES[f]) {
        if (hit >= 0) break
        hit = h.findIndex((x, i) => ok(i) && (exact ? x === n : n.length > 2 && x.startsWith(n)))
      }
    if (hit >= 0) {
      out[f] = hit
      used.add(hit)
    }
  }
  return out
}

export const mappingReady = (m: Mapping) => m.date !== undefined && (m.amount !== undefined || m.liters !== undefined)

/** Wiersz z nagłówkami: ten z pierwszych 30, w którym rozpoznajemy najwięcej kolumn (nad nim bywa opis raportu). */
export function findHeader(rows: Cell[][]): { row: number; mapping: Mapping } | null {
  let best: { row: number; mapping: Mapping; score: number } | null = null
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const mapping = mapHeaders(rows[i] ?? [])
    const score = Object.keys(mapping).length + (mappingReady(mapping) ? 5 : 0)
    if (score >= 2 && (!best || score > best.score)) best = { row: i, mapping, score }
  }
  return best && { row: best.row, mapping: best.mapping }
}

const NOT_FUEL =
  /ad ?blue|myjni|mycie|olej silnik|plyn(?!n)|oplat|autostrad|winiet|parking|sklep|gastro|kawa|hot ?dog|akcesori/
const FUEL =
  /\bon\b|diesel|olej napedow|benzyn|\bpb ?\d*|\beb? ?9[58]|\be ?(?:5|10)\b|\beuro ?9[58]|bezolow|verva|v-?power|ultimate|miles|efecta|dynamic|lpg|autogaz|\bgaz\b|cng|paliw|super ?9[58]|euro ?super|petrol|gasoline|hvo|energia|ladowani|charging|\bkwh\b/

/** Paliwo czy inny zakup na karcie (AdBlue, myjnia, płyny). Bez nazwy produktu, ale z litrami = paliwo. */
export function productKind(product: string | null, liters: number | null): 'fuel' | 'other' {
  const t = (product ?? '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '')
  if (NOT_FUEL.test(t)) return 'other'
  if (FUEL.test(t)) return 'fuel'
  return !t && liters ? 'fuel' : 'other'
}

export interface FuelRow {
  tx_date: string
  tx_time: string | null
  card_number: string | null
  registration: string | null
  driver: string | null
  product: string | null
  kind: 'fuel' | 'other'
  liters: number | null
  amount: number | null
  currency: string
  odometer: number | null
  station: string | null
  receipt: string | null
}

const time = (v: Cell): string | null => {
  if (typeof v === 'number' && v > 0) {
    // Godzina w Excelu to ułamek doby
    const min = Math.round((v % 1) * 1440) % 1440
    return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
  }
  const m = String(v ?? '').match(/(?:^|[\sT])(\d{1,2}):(\d{2})/)
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null
}

export function buildRows(rows: Cell[][], header: number, m: Mapping): { rows: FuelRow[]; skipped: number } {
  const out: FuelRow[] = []
  let skipped = 0
  const cell = (r: Cell[], f: FuelField) => (m[f] === undefined ? undefined : r[m[f]!])
  for (const r of rows.slice(header + 1)) {
    if (!r.some(c => String(c ?? '').trim())) continue
    const date = parseDate(cell(r, 'date'))
    const liters = parseAmount(cell(r, 'liters'))
    const amount = parseAmount(cell(r, 'amount'))
    // Sumy, stopki i opisy nie mają daty albo wartości
    if (!date || (liters === null && amount === null)) {
      skipped++
      continue
    }
    const product = clean(cell(r, 'product'), 120)
    const odo = parseAmount(cell(r, 'odometer'))
    const cur = clean(cell(r, 'currency'), 3)?.toUpperCase()
    out.push({
      tx_date: date,
      tx_time: time(cell(r, 'time')) ?? (typeof cell(r, 'date') === 'string' ? time(cell(r, 'date')) : null),
      card_number: clean(cell(r, 'card'), 40)?.replace(/\s/g, '') ?? null,
      registration: normalizeRegistration(clean(cell(r, 'registration'), 20)) || null,
      driver: clean(cell(r, 'driver'), 120),
      product,
      kind: productKind(product, liters),
      liters,
      amount,
      currency: cur && /^[A-Z]{3}$/.test(cur) ? cur : 'UAH',
      odometer: odo !== null && odo > 0 && odo < 5_000_000 ? Math.round(odo) : null,
      station: clean(cell(r, 'station'), 160),
      receipt: clean(cell(r, 'receipt'), 60),
    })
  }
  return { rows: out, skipped }
}

/**
 * Klucz transakcji: ten sam plik (albo pliki z nachodzącymi okresami) wgrany drugi raz nic nie dubluje.
 * Dwa identyczne wiersze w jednym pliku to dwie transakcje, więc dostają kolejny numer.
 */
export function dedupeKeys(rows: FuelRow[]): string[] {
  const seen = new Map<string, number>()
  return rows.map(r => {
    const k = [r.card_number ?? r.registration, r.tx_date, r.tx_time, r.receipt, r.product, r.liters, r.amount]
      .map(x => x ?? '')
      .join('|')
    const n = (seen.get(k) ?? 0) + 1
    seen.set(k, n)
    return n === 1 ? k : `${k}|${n}`
  })
}

export interface FuelTx extends FuelRow {
  id: string
  card_id: string | null
  vehicle_id: string | null
  import_id: string
  created_at: string
}

export interface FuelStats {
  liters: number
  fuel: number
  other: number
  /** Kilometry między pierwszym i ostatnim tankowaniem ze stanem licznika */
  distance: number | null
  per100: number | null
  perKm: number | null
}

/**
 * Zużycie i koszt kilometra: litry i kwoty po pierwszym tankowaniu ze stanem licznika przez przejechane kilometry
 * (pierwsze tankowanie uzupełnia to, co spalono wcześniej). Bez stanów licznika kilometrów nie zgadujemy.
 */
export function fuelStats(txs: FuelTx[]): FuelStats {
  const pln = txs.filter(t => t.currency === 'UAH')
  const sum = (list: FuelTx[], k: 'liters' | 'amount') => round2(list.reduce((s, t) => s + (t[k] ?? 0), 0))
  const fuel = txs.filter(t => t.kind === 'fuel')
  const out: FuelStats = {
    liters: sum(fuel, 'liters'),
    fuel: sum(
      pln.filter(t => t.kind === 'fuel'),
      'amount',
    ),
    other: sum(
      pln.filter(t => t.kind !== 'fuel'),
      'amount',
    ),
    distance: null,
    per100: null,
    perKm: null,
  }
  const fills: FuelTx[] = []
  for (const t of fuel
    .filter(t => t.liters)
    .sort((a, b) => `${a.tx_date}${a.tx_time ?? ''}`.localeCompare(`${b.tx_date}${b.tx_time ?? ''}`))) {
    if (t.liters! > 0) fills.push(t)
    else {
      // Storno zdejmuje ostatnie tankowanie z tą samą liczbą litrów: nie było go, więc nie liczy się do spalania
      const i = fills.findLastIndex(f => f.liters === -t.liters!)
      if (i >= 0) fills.splice(i, 1)
    }
  }
  const first = fills.findIndex(t => t.odometer !== null)
  const last = fills.findLastIndex(t => t.odometer !== null)
  if (first < 0 || last <= first) return out
  const distance = fills[last].odometer! - fills[first].odometer!
  // Cofnięty albo pomylony licznik (np. dopisana cyfra) dałby bzdurny wynik
  if (distance <= 0 || distance > 60_000) return out
  const used = fills.slice(first + 1, last + 1)
  out.distance = distance
  out.per100 = round2((sum(used, 'liters') / distance) * 100)
  if (used.every(t => t.currency === 'UAH' && t.amount !== null)) out.perKm = round2(sum(used, 'amount') / distance)
  return out
}

/** Tankowania do sprawdzenia: drugie paliwo na tej samej karcie tego samego dnia. */
export function secondFills(txs: FuelTx[]): Set<string> {
  const out = new Set<string>()
  const seen = new Set<string>()
  const sorted = [...txs].sort((a, b) => (a.tx_time ?? '').localeCompare(b.tx_time ?? ''))
  for (const t of sorted) {
    if (t.kind !== 'fuel' || !t.card_id || (t.liters ?? 0) <= 0) continue
    const k = `${t.card_id}|${t.tx_date}`
    if (seen.has(k)) out.add(t.id)
    seen.add(k)
  }
  return out
}

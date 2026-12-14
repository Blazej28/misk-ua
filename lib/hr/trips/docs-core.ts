/**
 * Delegacje – bilety, hotele i inne dokumenty przypięte do delegacji. Czyste funkcje, bez bazy.
 * Plik identyczny w PL, SK i UA (słowa kluczowe dostawców z trzech krajów).
 */

export const TRIP_ITEM_KINDS = ['ticket', 'hotel', 'transport', 'other'] as const
export type TripItemKind = (typeof TRIP_ITEM_KINDS)[number]
export const PAID_BY = ['employee', 'company'] as const
export type PaidBy = (typeof PAID_BY)[number]

export interface TripItem {
  id?: string
  source: 'purchase' | 'document'
  ref_id: string
  kind: TripItemKind
  paid_by: PaidBy
  label: string
  date: string | null
  amount: number
  currency: string
  /** Kwota w walucie rozliczenia firmy (PLN / EUR / UAH) */
  amount_base: number
  nights: number | null
  /** Dokument jest też w Zestawieniu zwrotów (Zakupy → „Do zwrotu”) */
  in_refunds?: boolean
}

export interface TripCandidate extends Omit<TripItem, 'id'> {
  score: number
  /** Dlaczego proponujemy: 'kind' (hotel/bilet w nazwie), 'person' (dodała ta osoba), 'date' (w terminie) */
  reasons: ('kind' | 'person' | 'date')[]
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

const HOTEL = [
  'hotel',
  'hostel',
  'motel',
  'booking.com',
  'booking',
  'airbnb',
  'apartament',
  'apartment',
  'pensjonat',
  'nocleg',
  'ubytovan',
  'penzion',
  'accor',
  'ibis',
  'novotel',
  'mercure',
  'marriott',
  'hilton',
  'radisson',
  'holiday inn',
  'best western',
  'premier inn',
  'b&b hotels',
  'готел',
  'гостиниц',
  'хостел',
  'проживан',
]
const TICKET = [
  'ryanair',
  'wizz',
  'polskie linie lotnicze',
  'lot s.a',
  'lufthansa',
  'easyjet',
  'eurowings',
  'austrian airlines',
  'skyup',
  'linie lotnicze',
  'airlines',
  'airways',
  'pkp',
  'intercity',
  'polregio',
  'koleje',
  'flixbus',
  'regiojet',
  'leo express',
  'zssk',
  'zeleznicna spolocnost',
  'slovak lines',
  'ceske drahy',
  'bilet',
  'listok',
  'cestovn',
  'укрзалізниц',
  'мау',
  'авіа',
  'квиток',
  'автостанц',
]
const TRANSPORT = [
  'uber',
  'bolt',
  'free now',
  'freenow',
  'taxi',
  'taksówk',
  'taksi',
  'parking',
  'parkovan',
  'autostrad',
  'myto',
  'dialnic',
  'e-vinet',
  'виньет',
  'таксі',
  'паркув',
]

/** Rodzaj dokumentu z nazwy sprzedawcy / opisu. */
export function guessKind(text: string): TripItemKind {
  const t = norm(text)
  const has = (list: string[]) => list.some(w => t.includes(norm(w)))
  if (has(HOTEL)) return 'hotel'
  if (has(TICKET)) return 'ticket'
  if (has(TRANSPORT)) return 'transport'
  return 'other'
}

const dayMs = 86_400_000
const toDay = (iso: string) => Date.parse(iso.slice(0, 10) + 'T00:00:00Z')

/**
 * Ocena dokumentu jako kandydata do delegacji: bilety kupuje się zwykle wcześniej (do 60 dni),
 * hotel i dojazdy płaci się w czasie podróży albo zaraz po (do 14 dni).
 */
export function scoreCandidate(o: {
  date: string | null
  start: string
  end: string
  kind: TripItemKind
  byPerson: boolean
}): { score: number; reasons: TripCandidate['reasons'] } {
  const reasons: TripCandidate['reasons'] = []
  let score = 0
  if (o.kind !== 'other') {
    score += 3
    reasons.push('kind')
  }
  if (o.byPerson) {
    score += 2
    reasons.push('person')
  }
  if (o.date && o.start && o.end) {
    const d = toDay(o.date)
    const s = toDay(o.start)
    const e = toDay(o.end)
    if (d >= s && d <= e) {
      score += 3
      reasons.push('date')
    } else if (d >= s - 60 * dayMs && d < s && o.kind === 'ticket') {
      score += 2
      reasons.push('date')
    } else if (d > e && d <= e + 14 * dayMs) {
      score += 1
      reasons.push('date')
    }
  }
  return { score, reasons }
}

/** Okno dat, w którym szukamy dokumentów do delegacji. */
export function candidateWindow(start: string, end: string): { from: string; to: string } {
  const s = toDay(start || end)
  const e = toDay(end || start)
  return {
    from: new Date(s - 60 * dayMs).toISOString().slice(0, 10),
    to: new Date(e + 14 * dayMs).toISOString().slice(0, 10),
  }
}

const r2 = (n: number) => Math.round(n * 100) / 100

export interface ItemTotals {
  /** Zapłacone przez pracownika – do zwrotu w delegacji (w walucie rozliczenia) */
  employee: number
  /** W tym noclegi z rachunkiem zapłacone przez pracownika */
  employeeHotel: number
  employeeHotelNights: number
  /** Zapłacone przez firmę (faktura na firmę, karta firmowa) – koszt podróży, nie do zwrotu */
  company: number
  hotelCount: number
}

export function itemTotals(items: Pick<TripItem, 'kind' | 'paid_by' | 'amount_base' | 'nights'>[]): ItemTotals {
  const t: ItemTotals = { employee: 0, employeeHotel: 0, employeeHotelNights: 0, company: 0, hotelCount: 0 }
  for (const i of items) {
    const v = Math.max(0, Number(i.amount_base) || 0)
    if (i.kind === 'hotel') t.hotelCount++
    if (i.paid_by === 'company') t.company = r2(t.company + v)
    else {
      t.employee = r2(t.employee + v)
      if (i.kind === 'hotel') {
        t.employeeHotel = r2(t.employeeHotel + v)
        t.employeeHotelNights += Math.max(0, Math.floor(Number(i.nights) || 0))
      }
    }
  }
  return t
}

/** Dane przypięcia z formularza / od MiSKI → bezpieczny wiersz (bez kwot – kwoty bierzemy z bazy). */
export function cleanItemInput(v: unknown): {
  source: 'purchase' | 'document'
  ref_id: string
  kind: TripItemKind
  paid_by: PaidBy
  nights: number | null
} | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const source = o.source === 'document' ? 'document' : o.source === 'purchase' ? 'purchase' : null
  const ref = typeof o.ref_id === 'string' ? o.ref_id.trim() : ''
  if (!source || !/^[0-9a-f-]{36}$/i.test(ref)) return null
  const kind = (TRIP_ITEM_KINDS as readonly string[]).includes(String(o.kind)) ? (o.kind as TripItemKind) : 'other'
  const paid_by = o.paid_by === 'company' ? 'company' : 'employee'
  const n = Math.floor(Number(o.nights))
  return {
    source,
    ref_id: ref.toLowerCase(),
    kind,
    paid_by,
    nights: kind === 'hotel' && n > 0 ? Math.min(n, 366) : null,
  }
}

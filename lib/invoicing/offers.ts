import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'
import { APP_LOCALE } from '@/lib/country'
import { calcInvoice, num, round2 } from './calc'
import { isVatRateCode } from './vat'
import { calcCosting, cleanItemCosting, cleanOfferCosting, type ItemCosting, type OfferCosting } from './costing'
import { cleanMatch, type OfferItemMatch } from './offer-match'

/** Pozycja oferty (zapisana w sales_offers.items). Cena zawsze netto. */
export interface OfferItem {
  product_id?: string | null
  name: string
  description?: string | null
  unit: string
  quantity: string
  unit_price: string
  discount_pct: string
  vat_rate: string
  /** Kalkulacja z kosztów (tylko firmy z włączoną kalkulacją); cena netto liczona z tych składników */
  costing?: ItemCosting | null
  /** Oferta z zapytania: dopasowanie punktu zapytania do pozycji cennika (trafność, alternatywy, akceptacja) */
  match?: OfferItemMatch | null
}

export type OfferStatus = 'draft' | 'sent' | 'accepted' | 'rejected'

export const OFFER_STATUS_LABEL: Record<OfferStatus, string> = {
  draft: 'Szkic',
  sent: 'Wysłana',
  accepted: 'Zaakceptowana',
  rejected: 'Odrzucona',
}

/** Auto klienta w ofercie (myjnia, detailing, oklejanie): sales_offers.vehicle */
export interface OfferVehicle {
  registration: string
  vin?: string | null
  make?: string | null
  model?: string | null
  year?: number | null
  color?: string | null
  mileage?: number | null
}

/** Czy VIN wygląda na standardowy 17-znakowy (bez I, O, Q). Tylko podpowiedź, nie blokuje zapisu. */
export const isStandardVin = (vin: string) => /^[A-HJ-NPR-Z0-9]{17}$/.test(vin.toUpperCase().replace(/\s/g, ''))

/** Czyści dane auta z żądania. null = bez auta. */
export function cleanOfferVehicle(v: unknown): OfferVehicle | null | { error: string } {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'object') return { error: 'Nieprawidłowe dane auta' }
  const r = v as Record<string, unknown>
  const registration = (str(r.registration, 20) ?? '').toUpperCase()
  const vin = (str(r.vin, 30) ?? '').toUpperCase().replace(/\s/g, '')
  const make = str(r.make, 60)
  const model = str(r.model, 80)
  if (!registration && !vin && !make && !model) return null
  // Starsze auta i pojazdy spoza UE mają VIN krótszy lub z I/O/Q, więc nie blokujemy zapisu: tylko litery i cyfry, maks. 17
  if (vin && !/^[A-Z0-9]{1,17}$/.test(vin)) return { error: 'Pole VIN: tylko litery i cyfry, najwyżej 17 znaków' }
  const int = (x: unknown, max: number) => {
    const n = Math.round(num(x as string))
    return n > 0 && n <= max ? n : null
  }
  return {
    registration,
    vin: vin || null,
    make,
    model,
    year: int(r.year, 2100),
    color: str(r.color, 40),
    mileage: int(r.mileage, 5_000_000),
  }
}

/** Krótki opis auta: „Toyota RAV4 · PO 1DEMO · VIN …” */
export function vehicleLabel(v: OfferVehicle | null | undefined): string {
  if (!v) return ''
  return [[v.make, v.model].filter(Boolean).join(' '), v.registration, v.vin ? `VIN ${v.vin}` : null]
    .filter(Boolean)
    .join(' · ')
}

export interface Offer {
  id: string
  company_id: string
  /** po scripts/163: offer | delivery */
  doc_kind?: DocKind
  source_id?: string | null
  number: string
  title: string | null
  status: OfferStatus
  issue_date: string
  valid_until: string | null
  buyer_name: string | null
  buyer_nip: string | null
  buyer_address: string | null
  buyer_postal_code: string | null
  buyer_city: string | null
  buyer_email: string | null
  buyer_phone: string | null
  project_id: string | null
  currency: string
  items: OfferItem[]
  net_total: number
  vat_total: number
  gross_total: number
  notes: string | null
  invoice_id: string | null
  vehicle?: OfferVehicle | null
  costing?: OfferCosting | null
  created_at: string
  updated_at: string
}

/** Pozycja cennika (invoice_products). */
export interface CatalogProduct {
  id: string
  name: string
  kind: 'product' | 'service'
  unit: string
  net_price: number
  vat_rate: string
  currency: string
  pkwiu: string | null
  gtu: string | null
  active: boolean
  category?: string | null
  description?: string | null
  /** Składniki kalkulacji (cennik robocizny): materiał podstawowy, pomocniczy, robocizna za jednostkę */
  cost_base_material?: number | null
  cost_aux_material?: number | null
  cost_labor?: number | null
  /** Zestaw materiałów (zakładka „Zużycie materiałów”), z którego liczy się materiał pomocniczy */
  kit_id?: string | null
  /** Robocizna zaproponowana przez AI, do zatwierdzenia (pokazywana na czerwono) */
  cost_labor_proposal?: boolean | null
  cost_labor_note?: string | null
  /** Dział cennika (np. „Sucha zabudowa”); NULL = „Inne” albo jeszcze nie dobrany */
  department_id?: string | null
  /** Dział dobrało AI (do sprawdzenia) */
  department_ai?: boolean | null
}

/** Jednostki proponowane w cenniku (można wpisać własną). */
export const PRICE_UNITS = ['m²', 'mb', 'm³', 'szt.', 'godz.', 'kpl.', 'usł.', 'dzień', 'ryczałt', 'kg', 't', 'l']

const str = (v: unknown, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** Czyści pozycje z żądania; puste wiersze (bez nazwy) są pomijane. */
export function cleanOfferItems(v: unknown): OfferItem[] | { error: string } {
  if (!Array.isArray(v)) return []
  const out: OfferItem[] = []
  for (const raw of v.slice(0, 500)) {
    const r = (raw ?? {}) as Record<string, unknown>
    const name = str(r.name, 512)
    if (!name) continue
    const qty = num(r.quantity as string)
    const price = num(r.unit_price as string)
    const disc = num(r.discount_pct as string)
    if (price < 0) return { error: `Ujemna cena w pozycji „${name}”` }
    if (disc < 0 || disc > 100) return { error: `Rabat w pozycji „${name}” musi być od 0 do 100%` }
    const rate = String(r.vat_rate ?? DEFAULT_VAT)
    if (!isVatRateCode(rate)) return { error: `Nieznana stawka VAT w pozycji „${name}”` }
    out.push({
      product_id: typeof r.product_id === 'string' && r.product_id ? r.product_id : null,
      name,
      description: str(r.description, 2000),
      unit: str(r.unit, 20) ?? 'szt.',
      quantity: String(qty || 0),
      unit_price: String(round2(price)),
      discount_pct: String(disc),
      vat_rate: rate,
      ...(r.costing ? { costing: cleanItemCosting(r.costing) } : {}),
      ...(r.match ? { match: cleanMatch(r.match) } : {}),
    })
  }
  return out
}

/** Cena netto pozycji z kalkulacją liczona od nowa ze składników (serwer nie ufa cenie z formularza). */
export function applyOfferCosting(items: OfferItem[], costing: OfferCosting | null): OfferItem[] {
  if (!costing) return items.map(({ costing: _c, ...rest }) => rest)
  return items.map(it =>
    it.costing ? { ...it, unit_price: String(round2(calcCosting(it.costing, costing).price)) } : it,
  )
}

export function offerTotals(items: OfferItem[]) {
  const c = calcInvoice(items, 'net')
  return { net_total: c.net_total, vat_total: c.vat_total, gross_total: c.gross_total }
}

/** Rodzaj dokumentu w tabeli ofert: oferta, zamówienie (tylko SK), WZ – wydanie zewnętrzne (sql: scripts/163). */
export type DocKind = 'offer' | 'order' | 'delivery'
/** Zakładki w wersji PL: oferty i WZ (zamówienia ma na razie tylko wersja SK). */
export const DOC_KINDS: readonly DocKind[] = ['offer', 'delivery']
export const DOC_KIND_PREFIX: Record<DocKind, string> = { offer: 'OF', order: 'ZAM', delivery: 'ВН' }
export const DOC_KIND_LABEL: Record<DocKind, { one: string; many: string; new: string }> = {
  offer: { one: 'Oferta', many: 'Oferty', new: 'Nowa oferta' },
  order: { one: 'Zamówienie', many: 'Zamówienia', new: 'Nowe zamówienie' },
  delivery: { one: 'Видаткова накладна', many: 'Видаткові накладні', new: 'Нова видаткова накладна' },
}
/** Statusy w zależności od rodzaju (wartości w bazie te same co w ofercie). */
export const DOC_STATUS_LABEL: Record<DocKind, Record<OfferStatus, string>> = {
  offer: OFFER_STATUS_LABEL,
  order: { draft: 'Przyjęte', sent: 'Potwierdzone', accepted: 'Zrealizowane', rejected: 'Anulowane' },
  delivery: { draft: 'Чернетка', sent: 'Відвантажено', accepted: 'Отримано покупцем', rejected: 'Анульовано' },
}

/** Adres listy dokumentów danego rodzaju: WZ mają własny ekran i moduł (/invoices/wz), reszta jest w Ofertach. */
export function docBase(kind: DocKind | null | undefined): string {
  return kind === 'delivery' ? '/invoices/wz' : '/invoices/offers'
}

/** Moduł programu, do którego należy dokument (WZ można włączać i wyłączać osobno od Ofert). */
export function docModule(kind: DocKind | null | undefined): 'wz' | 'offers' {
  return kind === 'delivery' ? 'wz' : 'offers'
}

export function docKindOf(v: unknown): DocKind {
  return v === 'order' || v === 'delivery' ? v : 'offer'
}

/** Numer dokumentu: OF/7/2026, WZ/12/2026 */
export function offerNumber(seq: number, year: number, kind: DocKind = 'offer') {
  return `${DOC_KIND_PREFIX[kind]}/${seq}/${year}`
}

/** Pola nagłówka oferty z body żądania (tylko podane pola). */
export function offerFieldsFromBody(body: Record<string, unknown>): Record<string, unknown> | { error: string } {
  const row: Record<string, unknown> = {}
  for (const k of [
    'title',
    'buyer_name',
    'buyer_nip',
    'buyer_address',
    'buyer_postal_code',
    'buyer_city',
    'buyer_email',
    'buyer_phone',
  ] as const) {
    if (k in body) row[k] = str(body[k], 300)
  }
  if ('notes' in body) row.notes = str(body.notes, 5000)
  const date = /^\d{4}-\d{2}-\d{2}$/
  if ('issue_date' in body) {
    if (typeof body.issue_date !== 'string' || !date.test(body.issue_date)) return { error: 'Podaj datę oferty' }
    row.issue_date = body.issue_date
  }
  if ('valid_until' in body) {
    const v = body.valid_until
    if (v && (typeof v !== 'string' || !date.test(v))) return { error: 'Nieprawidłowa data ważności' }
    row.valid_until = v || null
  }
  if ('status' in body) {
    if (!['draft', 'sent', 'accepted', 'rejected'].includes(String(body.status)))
      return { error: 'Nieznany status oferty' }
    row.status = body.status
  }
  if ('project_id' in body)
    row.project_id = typeof body.project_id === 'string' && body.project_id ? body.project_id : null
  if ('currency' in body) row.currency = (str(body.currency, 3) ?? 'UAH').toUpperCase()
  if ('vehicle' in body) {
    const vehicle = cleanOfferVehicle(body.vehicle)
    if (vehicle && 'error' in vehicle) return vehicle
    row.vehicle = vehicle
  }
  if ('costing' in body) row.costing = cleanOfferCosting(body.costing)
  if ('items' in body) {
    const cleaned = cleanOfferItems(body.items)
    if ('error' in cleaned) return cleaned
    // Kalkulacja przychodzi razem z pozycjami; bez niej pozycje nie niosą składników kosztów
    const items = 'costing' in body ? applyOfferCosting(cleaned, row.costing as OfferCosting | null) : cleaned
    row.items = items
    Object.assign(row, offerTotals(items))
  }
  return row
}

/** Wiersz wklejony z Excela lub notatek: nazwa; jednostka; cena netto; [VAT]; [kategoria] */
export function parsePriceLine(
  line: string,
): { name: string; unit: string; net_price: string; vat_rate: string; category: string } | null {
  const parts = line.split(/\t|;/).map(p => p.trim())
  if (parts.length < 3 || !parts[0]) return null
  const price = parts[2].replace(/\s|грн|₴|zł|pln|uah/gi, '').replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(price)) return null
  const vat = (parts[3] ?? '').replace('%', '').trim().toLowerCase()
  return {
    name: parts[0],
    unit: parts[1] || 'szt.',
    net_price: price,
    vat_rate: isVatRateCode(vat) ? vat : '',
    category: parts[4] ?? '',
  }
}

export interface InquiryDraft {
  id: string
  number: string
  link: string
  buyer: string | null
  items: number
  matched: number
  to_price: number
  net_total: number
  gross_total: number
  missing: string | null
}

/** Krótkie podsumowanie szkicu (WhatsApp, MiSKa). */
export function inquiryDraftSummary(d: InquiryDraft): string {
  const zl = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return [
    `📝 Szkic oferty ${d.number}${d.buyer ? ` dla: ${d.buyer}` : ''}`,
    `Pozycji: ${d.items} (z cennika: ${d.matched}${d.to_price ? `, do wyceny: ${d.to_price}` : ''})`,
    `Razem: ${zl(d.net_total)} грн netto / ${zl(d.gross_total)} грн brutto${d.to_price ? ' (bez pozycji do wyceny)' : ''}`,
    d.missing ? `Brakuje: ${d.missing}` : null,
    `Sprawdź i popraw przed wysłaniem klientowi: ${d.link}`,
  ]
    .filter(Boolean)
    .join('\n')
}

/** Czy tekst prosi o ofertę / wycenę (WhatsApp, MiSKa). Tekst znormalizowany: małe litery, bez polskich znaków. */
export function looksLikeOfferRequest(normalized: string): boolean {
  if (
    /(?:підготу|зроб|створ|склад|вистав|підготов|сдела)[\p{L}]* (?:[\p{L}]+ )?(?:комерціин[\p{L}]* |комерційн[\p{L}]* )?(?:пропозиці|кошторис|розрахунок вартості)|запит[\p{L}]* (?:на |про )?(?:пропозиці|комерц)|^\s*(?:пропозиція|комерційна пропозиція|кошторис)/u.test(
      normalized,
    )
  )
    return true
  return /\b(przygotuj|zrob|stworz|przygotowac|zrobic|wystaw|utworz)\w* (\w+ )?(oferte|wycene|kosztorys)|\bzapytani\w* ofertow|\bzapytanie o (oferte|wycene)|^\s*(oferta|wycena)\b/.test(
    normalized,
  )
}

/** Klucz odbiorcy dokumentu: NIP (same cyfry) albo nazwa. Faktura z kilku WZ musi mieć jednego odbiorcę. */
export function docBuyerKey(d: Pick<Offer, 'buyer_nip' | 'buyer_name'>): string {
  const nip = (d.buyer_nip ?? '').replace(/\D/g, '')
  return nip || (d.buyer_name ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Tekst uwag faktury o dokumentach źródłowych (drukuje się na fakturze, dlatego w języku faktury). */
export function sourceDocsNote(docs: Pick<Offer, 'number' | 'title' | 'doc_kind'>[]): string {
  if (!docs.length) return ''
  const vn = docs.filter(d => d.doc_kind === 'delivery')
  if (vn.length === docs.length)
    return `${vn.length > 1 ? 'Згідно з видатковими накладними №' : 'Згідно з видатковою накладною №'} ${vn.map(d => d.number).join(', ')}`
  const of = docs[0]
  return `Згідно з комерційною пропозицією № ${of.number}${of.title ? ` (${of.title})` : ''}`
}

/**
 * Faktura z jednej lub kilku WZ (albo z oferty): wspólne pozycje. Te same pozycje (nazwa, j.m., cena,
 * rabat, VAT) z różnych dokumentów łączą się w jedną linię z sumą ilości.
 */
export function mergeSourceDocs(
  docs: Pick<Offer, 'number' | 'buyer_nip' | 'buyer_name' | 'currency' | 'items' | 'invoice_id'>[],
): {
  items: OfferItem[]
  error: string | null
  alreadyInvoiced: string[]
} {
  if (!docs.length) return { items: [], error: 'Не вибрано жодного документа', alreadyInvoiced: [] }
  if (new Set(docs.map(docBuyerKey)).size > 1)
    return {
      items: [],
      error: 'Вибрані накладні мають різних покупців. Рахунок виставляється за накладними одного покупця.',
      alreadyInvoiced: [],
    }
  if (new Set(docs.map(d => d.currency || 'UAH')).size > 1)
    return { items: [], error: 'Вибрані накладні в різних валютах.', alreadyInvoiced: [] }
  const out: OfferItem[] = []
  const byKey = new Map<string, OfferItem>()
  for (const d of docs) {
    for (const it of d.items ?? []) {
      if (!it.name?.trim()) continue
      const key = [
        it.product_id ?? '',
        it.name.trim().toLowerCase(),
        it.unit,
        num(it.unit_price),
        num(it.discount_pct),
        it.vat_rate,
      ].join('|')
      const prev = byKey.get(key)
      if (prev) {
        prev.quantity = String(Math.round((num(prev.quantity) + num(it.quantity)) * 1000) / 1000)
      } else {
        const copy = { ...it }
        byKey.set(key, copy)
        out.push(copy)
      }
    }
  }
  return { items: out, error: null, alreadyInvoiced: docs.filter(d => d.invoice_id).map(d => d.number) }
}

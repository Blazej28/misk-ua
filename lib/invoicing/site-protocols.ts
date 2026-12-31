import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { APP_LOCALE } from '@/lib/country'
import type { ProtocolReading } from './protocol-ai'
import { round2 } from '@/lib/utils'

/**
 * Protokół odbioru robót (budowy) sporządzany w programie przez protokolanta: tabela site_protocols.
 * Wzór: „PROTOKÓŁ ODBIORU ROBÓT” – budowa, umowa, zleceniodawca, wykonawca, okres, tabela prac
 * (nazwa, jednostka, ilość, stawka, wartość) i wartość netto. Właściciel firmy zatwierdza protokół
 * i jednym kliknięciem robi z niego szkic faktury (ten sam mechanizm co „Faktura z protokołu”).
 * Plik bez zależności serwerowych, używany i w API, i w UI.
 */

export interface SiteProtocolItem {
  name: string
  unit: string
  quantity: number
  unit_price: number
  net: number
}

export type SiteProtocolStatus = 'draft' | 'submitted' | 'approved' | 'rejected'

export interface SignedFile {
  path: string
  name: string
  mime: string
  size: number
}

export interface SiteProtocol {
  id: string
  company_id: string
  writer_id: string | null
  project_id: string | null
  number: string
  status: SiteProtocolStatus
  protocol_date: string
  site: string | null
  contract_number: string | null
  period_from: string | null
  period_to: string | null
  client_name: string | null
  client_nip: string | null
  client_address: string | null
  client_representative: string | null
  contractor_name: string | null
  contractor_nip: string | null
  contractor_representative: string | null
  items: SiteProtocolItem[]
  net_total: number
  notes: string | null
  signed_file: SignedFile | null
  reject_reason: string | null
  submitted_at: string | null
  approved_at: string | null
  invoice_id: string | null
  created_at: string
  updated_at: string
}

export const SITE_PROTOCOL_STATUS_LABEL: Record<SiteProtocolStatus, string> = {
  draft: 'Szkic',
  submitted: 'Do zatwierdzenia',
  approved: 'Zatwierdzony',
  rejected: 'Do poprawy',
}

/** Protokolant może zmieniać protokół, dopóki firma go nie zatwierdziła. */
export const writerCanEdit = (s: SiteProtocolStatus) => s === 'draft' || s === 'rejected' || s === 'submitted'

/** Numer protokołu: PR/3/2026 */
export const siteProtocolNumber = (seq: number, year: number) => `PR/${seq}/${year}`

export const SITE_PROTOCOL_UNITS = ['kpl', 'm2', 'mb', 'm3', 'szt', 'godz', 'usł', 'kg', 't']

/** Pola do edycji (tekstowe, z limitem długości). */
const TEXT_FIELDS: Record<string, number> = {
  site: 300,
  contract_number: 100,
  client_name: 300,
  client_nip: 20,
  client_address: 300,
  client_representative: 200,
  contractor_name: 300,
  contractor_nip: 20,
  contractor_representative: 200,
  notes: 3000,
}
const DATE_FIELDS = ['protocol_date', 'period_from', 'period_to'] as const

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** Liczba z pola formularza: „1 990,50” → 1990.5 */
export function parseAmount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  const t = v
    .replace(/\s| /g, '')
    .replace(/грн|₴|zł|pln|uah/gi, '')
    .replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

/**
 * Pozycja protokołu. Wartość = ilość × stawka; gdy nie podano stawki (np. „kpl” za 20 000),
 * stawką jest wartość podzielona przez ilość.
 */
export function cleanItem(raw: unknown): SiteProtocolItem | null {
  const r = (raw ?? {}) as Record<string, unknown>
  const name = str(r.name, 300)
  if (!name) return null
  const unit = str(r.unit, 20) ?? 'kpl'
  let quantity = parseAmount(r.quantity)
  let unitPrice = parseAmount(r.unit_price)
  const net = parseAmount(r.net)
  if (quantity === null || quantity <= 0) quantity = 1
  if (unitPrice === null) unitPrice = net !== null ? round2(net / quantity) : 0
  if (unitPrice < 0 || unitPrice > 1e9 || quantity > 1e9) return null
  return {
    name,
    unit,
    quantity: round2(quantity * 1000) / 1000,
    unit_price: round2(unitPrice),
    net: round2(quantity * unitPrice),
  }
}

export const protocolNet = (items: SiteProtocolItem[]) => round2(items.reduce((s, i) => s + i.net, 0))

/** Pola protokołu z body żądania (tylko podane pola). */
export function siteProtocolFieldsFromBody(body: Record<string, unknown>): Record<string, unknown> | { error: string } {
  const row: Record<string, unknown> = {}
  for (const [k, max] of Object.entries(TEXT_FIELDS)) if (k in body) row[k] = str(body[k], max)
  for (const k of DATE_FIELDS) {
    if (!(k in body)) continue
    const v = body[k]
    if (v === null || v === '') {
      if (k === 'protocol_date') return { error: 'Podaj datę protokołu' }
      row[k] = null
      continue
    }
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: 'Nieprawidłowa data' }
    row[k] = v
  }
  if (typeof row.period_from === 'string' && typeof row.period_to === 'string' && row.period_from > row.period_to)
    return { error: 'Początek okresu jest późniejszy niż koniec' }
  if ('items' in body) {
    if (!Array.isArray(body.items)) return { error: 'Nieprawidłowa lista prac' }
    const items = body.items
      .slice(0, 200)
      .map(cleanItem)
      .filter((i): i is SiteProtocolItem => !!i)
    row.items = items
    row.net_total = protocolNet(items)
  }
  return row
}

/** Co jeszcze trzeba uzupełnić, zanim protokół trafi do firmy. */
export function missingForSubmit(p: Pick<SiteProtocol, 'items' | 'client_name' | 'protocol_date'>): string | null {
  if (!p.protocol_date) return 'Podaj datę protokołu'
  if (!p.client_name) return 'Podaj zleceniodawcę'
  if (!p.items.length) return 'Dodaj co najmniej jedną wykonaną pracę'
  if (!p.items.some(i => i.net > 0)) return 'Podaj wartość wykonanych prac'
  return null
}

/**
 * Protokół jako „odczyt” dla szkicu faktury (ten sam kształt co odczyt AI z pliku PDF).
 * Fakturę wystawia WYKONAWCA (firma w programie), nabywcą jest ZLECENIODAWCA.
 */
export function readingFromSiteProtocol(p: SiteProtocol): ProtocolReading {
  const nip = (p.client_nip ?? '').replace(/\D/g, '')
  return {
    is_protocol: true,
    buyer_name: p.client_name,
    buyer_nip: hasTaxIdLength(nip) ? nip : null,
    buyer_address: p.client_address,
    contract_number: p.contract_number,
    site: p.site,
    site_address: null,
    protocol_date: p.protocol_date,
    period_from: p.period_from,
    period_to: p.period_to,
    items: p.items.filter(i => i.net > 0).map(i => ({ ...i })),
    net_total: p.net_total,
    vat_rate: null,
    confidence: 1,
    note: null,
  }
}

export const fmtQty = (n: number) => n.toLocaleString(APP_LOCALE, { maximumFractionDigits: 3 })
export const fmtMoney = (n: number) =>
  n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const plDateShort = (iso: string | null | undefined) =>
  iso ? iso.slice(0, 10).split('-').reverse().join('.') : ''

/** Podpowiedzi do formularza protokolanta (np. zleceniodawca, którego reprezentuje). */
/** Protokolant z własnej firmy (nie z zaproszenia): Właściciel albo osoba z uprawnieniem „Protokoły”. */
export const isInternalWriter = (defaults: unknown) => ((defaults ?? {}) as Record<string, unknown>).internal === '1'

export function cleanWriterDefaults(v: unknown): Record<string, string> {
  const r = (v ?? {}) as Record<string, unknown>
  const out: Record<string, string> = {}
  for (const [k, max] of [
    ['client_name', 300],
    ['client_nip', 20],
    ['client_address', 300],
    ['client_representative', 200],
    ['site', 300],
    ['contract_number', 100],
  ] as const) {
    const s = str(r[k], max)
    if (s) out[k] = s
  }
  // „Jedyny protokolant tego zleceniodawcy”: dostaje automatycznie protokoły i projekty z tym NIP-em
  if (out.client_nip && (r.sole_writer === true || r.sole_writer === '1' || r.sole_writer === 'true'))
    out.sole_writer = '1'
  // „Wystawione faktury”: tylko z przypisanych projektów albo wszystkie zleceniodawcy (domyślnie nie widzi)
  if (out.client_nip && (r.show_invoices === 'projects' || r.show_invoices === 'all'))
    out.show_invoices = r.show_invoices
  // Protokolant z własnej firmy (Właściciel / osoba z uprawnieniem „Protokoły”): widzi wszystkie projekty firmy
  if (r.internal === '1' || r.internal === true) out.internal = '1'
  return out
}

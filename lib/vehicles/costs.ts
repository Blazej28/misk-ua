import { round2 } from '@/lib/utils'
import type { EventKind } from './core'
import { readCarSplit } from './car-split'

/** Koszty auta: zdarzenia (tankowania, serwisy), faktury z KSeF, dokumenty i polisy przypisane do auta — bez liczenia dwa razy. */

export type CostGroup = 'fuel' | 'service' | 'tires' | 'insurance' | 'leasing' | 'other'
export const COST_GROUP_LABEL: Record<CostGroup, string> = {
  fuel: 'Paliwo',
  service: 'Serwis, olej, przeglądy',
  tires: 'Opony',
  insurance: 'Polisy',
  leasing: 'Leasing',
  other: 'Inne faktury i dokumenty',
}

export interface CostLine {
  id: string
  source: 'event' | 'ksef' | 'document' | 'policy'
  group: CostGroup
  date: string
  title: string
  amount: number
  currency: string
  href?: string | null
}

const groupOfKind = (k: EventKind): CostGroup =>
  k === 'fuel' ? 'fuel' : k === 'tires' ? 'tires' : k === 'other' ? 'other' : 'service'

const FUEL_WORDS = /orlen|bp |shell|circle ?k|moya|amic|lotos|stacja|paliw|diesel|benzyn|lpg/i
const LEASING_WORDS = /leasing|lease|masterlease|prime car management/i
const TIRE_WORDS = /opon|wulkaniz|tire/i
const SERVICE_WORDS = /serwis|warsztat|mechani|olej|przegl|stacja kontroli|skp|naprawa|części|auto ?części/i

/** Grupa kosztu faktury / dokumentu bez zdarzenia — po nazwie sprzedawcy. */
export function guessGroup(text: string | null | undefined): CostGroup {
  const t = text ?? ''
  if (LEASING_WORDS.test(t)) return 'leasing'
  if (TIRE_WORDS.test(t)) return 'tires'
  if (FUEL_WORDS.test(t)) return 'fuel'
  if (SERVICE_WORDS.test(t)) return 'service'
  return 'other'
}

export interface CostInputs {
  events: {
    id: string
    kind: EventKind
    status: string
    event_date: string
    amount: number | string | null
    currency: string
    station: string | null
    notes: string | null
    document_id: string | null
    ksef_invoice_id: string | null
  }[]
  ksef: {
    id: string
    issue_date: string | null
    seller_name: string | null
    invoice_number: string | null
    gross_amount: number | string | null
    currency: string | null
    /** Podział faktury na auta: temu autu liczymy tylko jego część */
    car_split?: unknown
  }[]
  /** Auto, dla którego liczymy (potrzebne przy fakturach podzielonych na auta) */
  vehicleId?: string
  documents: {
    id: string
    doc_date: string | null
    created_at: string
    file_name: string | null
    counterparty: string | null
    amount: number | string | null
    currency: string | null
  }[]
  policies: {
    id: string
    start_date: string
    policy_number: string
    insurer_name: string | null
    premium_amount: number | string | null
  }[]
  /** Faktury przypięte do umowy leasingu auta (grupa „Leasing”). */
  leaseInvoiceIds?: Set<string>
}

const n = (v: number | string | null | undefined) => {
  const x = typeof v === 'number' ? v : Number(v ?? NaN)
  return Number.isFinite(x) ? x : null
}

/** Faktura zbiorcza za karty paliwowe: te same tankowania są już w historii auta (import transakcji albo zdjęcia). */
function coveredByCards(events: CostInputs['events'], date: string, amount: number): boolean {
  const from = new Date(Date.parse(`${date}T12:00:00Z`) - 45 * 86_400_000).toISOString().slice(0, 10)
  const sum = events
    .filter(
      e =>
        e.kind === 'fuel' &&
        e.status !== 'draft' &&
        !e.ksef_invoice_id &&
        !e.document_id &&
        e.event_date >= from &&
        e.event_date <= date,
    )
    .reduce((s, e) => s + (n(e.amount) ?? 0), 0)
  return sum >= amount * 0.9
}

export function vehicleCosts(
  i: CostInputs,
  range?: { from: string; to: string },
): { lines: CostLine[]; totals: Record<CostGroup, number>; total: number } {
  const inRange = (d: string) => !range || (d >= range.from && d <= range.to)
  const linkedKsef = new Map<string, CostInputs['events'][number]>()
  const linkedDocs = new Map<string, CostInputs['events'][number]>()
  for (const e of i.events) {
    if (e.ksef_invoice_id) linkedKsef.set(e.ksef_invoice_id, e)
    if (e.document_id) linkedDocs.set(e.document_id, e)
  }
  const lines: CostLine[] = []
  for (const e of i.events) {
    if (e.status === 'draft') continue
    const amount = n(e.amount)
    if (amount === null || !inRange(e.event_date)) continue
    lines.push({
      id: e.id,
      source: 'event',
      group: groupOfKind(e.kind),
      date: e.event_date,
      title: e.station ?? e.notes ?? '',
      amount,
      currency: e.currency,
    })
  }
  for (const k of i.ksef) {
    const parts = i.vehicleId ? readCarSplit(k.car_split) : null
    const own = parts?.filter(p => p.vehicle_id === i.vehicleId)
    const amount = own ? (own.length ? round2(own.reduce((s, p) => s + p.net + p.vat, 0)) : null) : n(k.gross_amount)
    const date = k.issue_date ?? ''
    // Faktura powiązana ze zdarzeniem z kwotą jest już policzona w zdarzeniu
    const ev = linkedKsef.get(k.id)
    if (amount === null || !inRange(date) || (ev && n(ev.amount) !== null && ev.status !== 'draft')) continue
    if (own && amount !== null && guessGroup(k.seller_name) === 'fuel' && coveredByCards(i.events, date, amount))
      continue
    lines.push({
      id: k.id,
      source: 'ksef',
      group: i.leaseInvoiceIds?.has(k.id) ? 'leasing' : ev ? groupOfKind(ev.kind) : guessGroup(k.seller_name),
      date,
      title: [k.seller_name, k.invoice_number].filter(Boolean).join(' · '),
      amount,
      currency: k.currency ?? 'UAH',
      href: `/ksef/${k.id}`,
    })
  }
  for (const d of i.documents) {
    const amount = n(d.amount)
    const date = d.doc_date ?? d.created_at.slice(0, 10)
    const ev = linkedDocs.get(d.id)
    if (amount === null || !inRange(date) || (ev && n(ev.amount) !== null && ev.status !== 'draft')) continue
    lines.push({
      id: d.id,
      source: 'document',
      group: ev ? groupOfKind(ev.kind) : guessGroup(`${d.counterparty ?? ''} ${d.file_name ?? ''}`),
      date,
      title: d.counterparty ?? d.file_name ?? 'Dokument',
      amount,
      currency: d.currency ?? 'UAH',
      href: '/client/documents',
    })
  }
  for (const p of i.policies) {
    const amount = n(p.premium_amount)
    if (amount === null || !inRange(p.start_date)) continue
    lines.push({
      id: p.id,
      source: 'policy',
      group: 'insurance',
      date: p.start_date,
      title: `Polisa ${p.policy_number}${p.insurer_name ? ` (${p.insurer_name})` : ''}`,
      amount,
      currency: 'UAH',
      href: '/client/insurance',
    })
  }
  lines.sort((a, b) => b.date.localeCompare(a.date))
  const totals: Record<CostGroup, number> = { fuel: 0, service: 0, tires: 0, insurance: 0, leasing: 0, other: 0 }
  for (const l of lines)
    if (l.currency === 'UAH') totals[l.group] = Math.round((totals[l.group] + l.amount) * 100) / 100
  const total = Math.round(Object.values(totals).reduce((s, x) => s + x, 0) * 100) / 100
  return { lines, totals, total }
}

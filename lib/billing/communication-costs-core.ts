import { UNIT_COSTS } from '@/lib/billing/unit-costs'
import { costUsd, pricedModel } from '@/lib/si-msk/pricing'

/**
 * Raport „Koszty komunikacji” (/nimda/koszty-komunikacji): kto ile wysłał i ile to kosztuje, wg osoby, firmy i rodzaju.
 * Wiersze liczy baza (communication_usage, migracja 478), tu jest tylko wycena i grupowanie. Bez treści wiadomości.
 */

/** Wiersz z funkcji communication_usage. */
export interface UsageRow {
  company_id: string | null
  person: string | null
  person_name: string | null
  kind: string
  model: string | null
  quantity: number
  usd: number
  tokens_in: number
  tokens_out: number
  cache_read: number
  cache_write: number
  amount: number
  currency: string | null
}

export const COST_KINDS = [
  { key: 'wa_in', label: 'Wiadomości do MiSKi (tekst)', hint: 'Meta nie liczy odebranych' },
  { key: 'wa_reply', label: 'Odpowiedzi MiSKi na WhatsAppie', hint: 'opłata Meta za każdą wysłaną' },
  { key: 'wa_notice', label: 'Powiadomienia WhatsApp', hint: 'opłata Meta' },
  { key: 'wa_marketing', label: 'Marketing WhatsApp', hint: 'opłata Meta' },
  { key: 'ask_whatsapp', label: 'Pytania do MiSKi na WhatsAppie', hint: 'praca AI, bez opłaty Meta za odpowiedź' },
  { key: 'ask_app', label: 'Pytania do MiSKi w aplikacji', hint: 'praca AI' },
  { key: 'photos', label: 'Zdjęcia', hint: 'rozpoznanie przez AI, np. zdjęcia z budowy' },
  { key: 'documents', label: 'Dokumenty', hint: 'faktury, paragony, protokoły, umowy: odczyt przez AI' },
  { key: 'voice', label: 'Głosówki', hint: 'przepisanie nagrania przez AI' },
  { key: 'clients', label: 'Wiadomości firm do ich klientów', hint: 'SMS, WhatsApp i e-mail, koszt operatora' },
  { key: 'other', label: 'Inne funkcje AI', hint: 'analizy, oferty, podpowiedzi w programie' },
  { key: 'platform', label: 'Praca własna MiSK', hint: 'baza przepisów i tłumaczenia programu' },
] as const
export type CostKind = (typeof COST_KINDS)[number]['key']

const DOCUMENT_SOURCES = ['documents', 'invoices', 'vehicles', 'contracts', 'hr-contracts', 'hr-attendance-photo']

/** Rodzaj w raporcie dla rodzaju z bazy; pliki z WhatsAppa liczymy osobno (`sent`), bo ich koszt to odczyt AI. */
export function costKind(kind: string): CostKind {
  if (kind === 'wa_text') return 'wa_in'
  if (kind === 'wa_voice' || /^ai:.*_voice$/.test(kind)) return 'voice'
  if (kind === 'wa_photo' || kind === 'ai:photos') return 'photos'
  if (kind === 'wa_file') return 'documents'
  if (kind.startsWith('client_')) return 'clients'
  if (/^ai:(kompendium|i18n)/.test(kind)) return 'platform'
  if (kind.startsWith('ai:')) return DOCUMENT_SOURCES.includes(kind.slice(3)) ? 'documents' : 'other'
  return COST_KINDS.some(k => k.key === kind) ? (kind as CostKind) : 'other'
}

export interface Cell {
  /** Ile wiadomości, pytań albo użyć AI */
  count: number
  /** Ile plików wysłano na WhatsAppie (zdjęcia i dokumenty) */
  sent: number
  pln: number
}
export type Cells = Partial<Record<CostKind, Cell>>

export interface CostGroup {
  key: string
  name: string
  /** Osoby: firmy, w których pisały; firmy: puste */
  companies: string[]
  /** Numer spoza MiSK albo automat (bez osoby) */
  known: boolean
  cells: Cells
  /** Wszystko, co osoba wysłała: wiadomości, pliki, głosówki na WhatsAppie i pytania w aplikacji */
  sent: number
  pln: number
}

export interface CommunicationCosts {
  month: string
  usd_pln: number
  people: CostGroup[]
  companies: CostGroup[]
  kinds: Cells
  previous: Cells
  /** Odpowiedzi MiSKi w miesiącu i ile z nich mieści się w bezpłatnej puli Meta */
  replies: { sent: number; free: number; free_pln: number }
  /** Pełny koszt wg cenników i koszt po odjęciu bezpłatnych odpowiedzi */
  total_pln: number
  real_pln: number
  /** Część użyć AI jest z modelu bez ceny */
  unpriced: boolean
}

const round = (n: number) => Math.round(n * 1e6) / 1e6

function rowUsd(r: UsageRow): { usd: number; unpriced: boolean } {
  if (r.kind === 'wa_reply' || r.kind === 'wa_notice')
    return { usd: r.quantity * UNIT_COSTS.wa_utility_usd, unpriced: false }
  if (r.kind === 'wa_marketing') return { usd: r.quantity * UNIT_COSTS.wa_marketing_usd, unpriced: false }
  if (!r.tokens_in && !r.tokens_out) return { usd: r.usd, unpriced: false }
  const late = costUsd(pricedModel(r.model, r.kind), r.tokens_in, r.tokens_out, {
    read: r.cache_read,
    write: r.cache_write,
  })
  return { usd: r.usd + (late ?? 0), unpriced: late === null }
}

const isUpload = (kind: string) => kind === 'wa_photo' || kind === 'wa_file'
const isSentByPerson = (kind: string) => /^wa_(text|voice|photo|file)$/.test(kind) || kind === 'ask_app'

function add(cells: Cells, r: UsageRow, pln: number) {
  const k = costKind(r.kind)
  const c = (cells[k] ??= { count: 0, sent: 0, pln: 0 })
  if (isUpload(r.kind)) c.sent += r.quantity
  else c.count += r.quantity
  c.pln = round(c.pln + pln)
}

/** „48600100200” → „+48 ••• ••• 200”: nieznany numer pokazujemy skrócony. */
const shortTel = (tel: string) => `numer spoza MiSK •••${tel.slice(-3)}`

export function buildCommunicationCosts(o: {
  month: string
  rows: UsageRow[]
  previous: UsageRow[]
  usdPln: number
  /** Kursy walut operatorów na zł (SMS i WhatsApp firm do klientów) */
  fx: Record<string, number>
  companyNames: Map<string, string>
}): CommunicationCosts {
  let unpriced = false
  const pln = (r: UsageRow) => {
    const { usd, unpriced: u } = rowUsd(r)
    unpriced ||= u
    const operator = r.amount ? r.amount * (o.fx[r.currency ?? 'USD'] ?? o.usdPln) : 0
    return usd * o.usdPln + operator
  }
  const people = new Map<string, CostGroup>()
  const companies = new Map<string, CostGroup>()
  const kinds: Cells = {}
  const group = (map: Map<string, CostGroup>, key: string, name: string, known: boolean) => {
    let g = map.get(key)
    if (!g) map.set(key, (g = { key, name, companies: [], known, cells: {}, sent: 0, pln: 0 }))
    return g
  }
  const companyName = (id: string | null) => (id ? (o.companyNames.get(id) ?? 'firma usunięta') : null)
  for (const r of o.rows) {
    const value = pln(r)
    add(kinds, r, value)
    const cName = companyName(r.company_id)
    const targets = [
      r.person
        ? group(
            people,
            r.person,
            r.person_name || (r.person.startsWith('tel:') ? shortTel(r.person.slice(4)) : 'konto usunięte'),
            !r.person.startsWith('tel:'),
          )
        : group(people, '', 'Automat (bez osoby)', false),
      group(companies, r.company_id ?? '', cName ?? 'Bez firmy', !!r.company_id),
    ]
    if (cName && !targets[0].companies.includes(cName)) targets[0].companies.push(cName)
    for (const g of targets) {
      add(g.cells, r, value)
      if (isSentByPerson(r.kind)) g.sent += r.quantity
      g.pln = round(g.pln + value)
    }
  }
  const previous: Cells = {}
  const seen = unpriced
  for (const r of o.previous) add(previous, r, pln(r))
  unpriced = seen
  const bySpend = (a: CostGroup, b: CostGroup) => b.pln - a.pln || b.sent - a.sent || a.name.localeCompare(b.name, 'pl')
  const replies = kinds.wa_reply?.count ?? 0
  const free = Math.min(replies, UNIT_COSTS.wa_free_replies)
  const free_pln = round(free * UNIT_COSTS.wa_utility_usd * o.usdPln)
  const total_pln = round(Object.values(kinds).reduce((s, c) => s + c.pln, 0))
  return {
    month: o.month,
    usd_pln: o.usdPln,
    people: [...people.values()].sort(bySpend),
    companies: [...companies.values()].sort(bySpend),
    kinds,
    previous,
    replies: { sent: replies, free, free_pln },
    total_pln,
    real_pln: round(total_pln - free_pln),
    unpriced,
  }
}

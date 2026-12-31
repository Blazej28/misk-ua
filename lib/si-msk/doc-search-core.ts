/**
 * MiSKa: wyszukiwanie dokumentów i zakupów we WSZYSTKICH firmach osoby (narzędzie „szukaj_dokumentow”).
 * Część bez zależności serwerowych (testowalna). Pobieranie danych: lib/si-msk/doc-search.ts.
 *
 * Jedno źródło prawdy dla pytań „czy paragon z Kauflandu jest w Zakupach”, „gdzie trafiła faktura z Bricomarche”,
 * „czy przeniesienie się udało”: Zakupy (KSeF, zdjęcia, paragony, e-mail – także szkice do zatwierdzenia)
 * i Moje dokumenty, z firmą, statusem, miejscem w aplikacji i linkiem.
 */
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { docFlowStatus, ksefFlowStatus, type FlowStatus } from '@/lib/documents/flow'
import { normalizeName } from './purchases-core'
import { MD_T } from '@/lib/invoicing/misk-delivery-texts'

export const DOC_SEARCH_DEFAULT_DAYS = 120
export const DOC_SEARCH_WIDE_DAYS = 730
export const DOC_SEARCH_MAX_ITEMS = 25

export interface DsCompany {
  id: string
  name: string
}

/** Faktura zakupu z tabeli Zakupów (KSeF albo utworzona ze zdjęcia / paragonu / e-maila). */
export interface DsPurchase {
  id: string
  company_id: string
  origin: string | null
  invoice_number: string | null
  ksef_number: string | null
  seller_name: string | null
  seller_nip: string | null
  issue_date: string | null
  created_at: string | null
  gross: number | null
  currency: string | null
  payment_status: string | null
  review_status: string | null
  photo_review_status: string | null
  booking_type: string | null
  booked_at: string | null
  category: string | null
  description: string | null
  document_id: string | null
}

/** Plik z „Moje dokumenty”. */
export interface DsDocument {
  id: string
  company_id: string
  document_type: string | null
  status: string | null
  verification_status: string | null
  verification_note: string | null
  source: string | null
  counterparty: string | null
  contractor_nip: string | null
  number: string | null
  amount: number | null
  currency: string | null
  doc_date: string | null
  created_at: string | null
  ksef_invoice_id: string | null
  sales_invoice_id: string | null
  duplicate_of: string | null
  purchase_ai_error: string | null
  file_name: string | null
  description: string | null
}

export interface DsItem {
  company_id: string
  purchase: DsPurchase | null
  doc: DsDocument | null
}

export interface DsTexts {
  /** Nazwa źródła e-faktur (PL: KSeF). */
  eInvoice: string
  currency: string
  statusLabels: Record<FlowStatus, string>
  /** documents.verification_note po przeniesieniu do firmy z NIP nabywcy */
  movedNote: string
  /** Identyfikator podatkowy (NIP / IČO / ЄДРПОУ) */
  taxId: string
}

const DOC_KIND: Record<string, string> = {
  cost_invoice: 'Faktura zakupu',
  receipt: 'Paragon',
  sales_invoice: 'Faktura sprzedaży',
  invoice: 'Faktura',
  contract: 'Umowa',
  protocol: 'Protokół',
  bank_statement: 'Wyciąg bankowy',
  insurance: 'Polisa',
  tax_letter: 'Pismo z urzędu',
  other: 'Inny dokument',
}

const SOURCE: Record<string, string> = {
  whatsapp: 'WhatsApp',
  email: 'e-mail',
  upload: 'Moje dokumenty',
  app: 'aplikacja',
  ksef: 'KSeF',
  chat: 'czat MiSKi',
}

const MONTHS = [
  'styczeń',
  'luty',
  'marzec',
  'kwiecień',
  'maj',
  'czerwiec',
  'lipiec',
  'sierpień',
  'wrzesień',
  'październik',
  'listopad',
  'grudzień',
]

export function addDaysIso(day: string, n: number): string {
  return new Date(Date.parse(day + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)
}

/** Okres wyszukiwania: domyślnie ostatnie 120 dni do dziś (data wystawienia ALBO dodania). */
export function searchPeriod(
  from: string | null | undefined,
  to: string | null | undefined,
  today: string,
  days = DOC_SEARCH_DEFAULT_DAYS,
): { from: string; to: string } {
  const ok = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  let a = ok(from) ? from : addDaysIso(today, -days)
  let b = ok(to) ? to : today
  if (a > b) [a, b] = [b, a]
  return { from: a, to: b }
}

/** Kwota z frazy („49,95”, „49.95 zł”, „90,39”) – null, gdy fraza nie jest kwotą. */
export function amountOf(query: string): number | null {
  const m = query.trim().match(/^(\d{1,9}(?:[  ]\d{3})*(?:[.,]\d{1,2})?)\s*(zł|zl|pln|eur|€|грн|uah)?$/i)
  if (!m) return null
  const n = Number(m[1].replace(/[  ]/g, '').replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : null
}

const digits = (s: string | null | undefined) => String(s ?? '').replace(/\D/g, '')

/** Słowa, które nic nie zawężają (MiSKa przekazuje frazę jak użytkownik). */
const STOP = new Set([
  'z',
  'ze',
  'w',
  'we',
  'od',
  'do',
  'na',
  'i',
  'a',
  'za',
  'ten',
  'ta',
  'to',
  'jest',
  'czy',
  'moj',
  'moje',
  'nasz',
  'nasza',
  'firmy',
  'firma',
  'dokument',
  'dokumenty',
])

export function itemFields(
  it: DsItem,
  categoryName?: string | null,
): { texts: string[]; ids: string[]; amounts: number[] } {
  const p = it.purchase
  const d = it.doc
  const texts = [
    p?.seller_name,
    p?.invoice_number,
    p?.ksef_number,
    p?.description,
    categoryName ?? p?.category,
    d?.counterparty,
    d?.number,
    d?.file_name,
    d?.description,
    d?.document_type ? DOC_KIND[d.document_type] : null,
    p && !d ? (p.origin === 'photo' ? 'zdjęcie paragon' : 'faktura') : null,
  ].filter((x): x is string => !!x)
  const ids = [p?.seller_nip, d?.contractor_nip, p?.invoice_number, d?.number, p?.ksef_number]
    .map(digits)
    .filter(x => x.length >= 5)
  const amounts = [p?.gross, d?.amount].filter((x): x is number => x != null && Number.isFinite(x))
  return { texts, ids, amounts }
}

/** Czy pozycja pasuje do frazy: kwota, NIP / numer (cyfry) albo wszystkie słowa we fragmentach nazw. */
export function itemMatches(query: string | null | undefined, it: DsItem): boolean {
  const q = String(query ?? '').trim()
  if (!q) return true
  const f = itemFields(it)
  const amount = amountOf(q)
  if (amount != null && f.amounts.some(a => Math.abs(Math.abs(a) - amount) < 0.011)) return true
  const qd = digits(q)
  if (qd.length >= 6 && qd.length >= q.replace(/[\s\-/.]/g, '').length - 2) {
    if (f.ids.some(id => id.includes(qd) || (qd.length >= 10 && id.endsWith(qd.slice(-10))))) return true
  }
  const hay = f.texts.map(normalizeName)
  const words = q
    .split(/\s+/)
    .map(w => normalizeName(w))
    .filter(w => w.length >= 2 && !STOP.has(w))
  if (!words.length) return amount == null && qd.length < 6
  // Odmiana („z Kauflandu”, „paragonu”, „Bricomarche'a”): wystarczy rdzeń bez 1–2 ostatnich liter (min. 4 litery)
  const stems = (w: string) => [w, w.slice(0, -1), w.slice(0, -2)].filter((x, i) => i === 0 || x.length >= 4)
  return words.every(w => stems(w).some(st => hay.some(h => h.includes(st))))
}

/** Łączy dokumenty z ich zakupami (documents.ksef_invoice_id / ksef_imported_invoices.document_id) w jedną pozycję. */
export function mergeItems(purchases: DsPurchase[], docs: DsDocument[]): DsItem[] {
  const byId = new Map(purchases.map(p => [p.id, p]))
  const used = new Set<string>()
  const out: DsItem[] = []
  for (const d of docs) {
    const p = (d.ksef_invoice_id && byId.get(d.ksef_invoice_id)) || null
    if (p) used.add(p.id)
    out.push({ company_id: d.company_id, doc: d, purchase: p })
  }
  const docIds = new Set(docs.map(d => d.id))
  for (const p of purchases) {
    if (used.has(p.id)) continue
    // Zakup ze zdjęcia, którego plik jest w innym okresie / innej firmie – pokazujemy sam zakup
    if (p.document_id && docIds.has(p.document_id)) continue
    out.push({ company_id: p.company_id, doc: null, purchase: p })
  }
  return out
}

export function inPeriod(it: DsItem, from: string, to: string): boolean {
  const days = [it.purchase?.issue_date, it.purchase?.created_at, it.doc?.doc_date, it.doc?.created_at]
    .filter((x): x is string => !!x)
    .map(x => x.slice(0, 10))
  return days.some(d => d >= from && d <= to)
}

const fmtDate = (d: string | null | undefined) =>
  d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : null

/** Data i godzina dodania w czasie polskim. */
export function fmtAdded(iso: string | null | undefined): string | null {
  if (!iso) return null
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return fmtDate(iso)
  return new Date(t).toLocaleString(APP_LOCALE, {
    timeZone: APP_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const money = (n: number, cur: string) =>
  `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`

const added = (it: DsItem) => it.doc?.created_at ?? it.purchase?.created_at ?? ''

/** Gdzie pozycja jest w aplikacji i w jakim stanie – zdanie dla modelu. */
export function whereText(it: DsItem, t: DsTexts): string {
  const p = it.purchase
  const d = it.doc
  if (d?.duplicate_of)
    return 'Moje dokumenty – oznaczony jako DUBEL (ten sam plik wysłany drugi raz; liczy się pierwszy egzemplarz, nie wchodzi drugi raz do kosztów)'
  if (d?.status === 'rejected' || p?.review_status === 'rejected') return 'odrzucony – nie liczy się do kosztów'
  if (p) {
    const month = p.issue_date
      ? `${MONTHS[Number(p.issue_date.slice(5, 7)) - 1]} ${p.issue_date.slice(0, 4)}`
      : 'bez daty'
    if (p.photo_review_status === 'pending') {
      return `Faktury → Zakupy, kafelek „Faktury i paragony ze zdjęć” – SZKIC do zatwierdzenia (odczyt AI do sprawdzenia; jeszcze nie ma go na liście zakupów ani w kosztach/VAT miesiąca – pojawi się w ${month} po „Zatwierdź”)`
    }
    const how =
      p.origin === 'photo'
        ? d?.source === 'email'
          ? 'z e-maila'
          : 'ze zdjęcia / pliku'
        : p.origin === 'misk'
          ? MD_T.sourceLong
          : `z ${t.eInvoice}`
    const paid =
      p.payment_status === 'paid'
        ? 'zapłacony'
        : p.payment_status === 'partially_paid'
          ? 'zapłacony częściowo'
          : 'nieopłacony'
    return `Faktury → Zakupy, miesiąc ${month} (zakup ${how}, jest na liście i w kosztach) · ${paid} · status: ${t.statusLabels[ksefFlowStatus(p)]}`
  }
  if (d) {
    const status = t.statusLabels[docFlowStatus(d)]
    if (d.sales_invoice_id) return `Faktury → Sprzedaż (faktura ze zdjęcia) · Moje dokumenty, status: ${status}`
    if (d.document_type === 'cost_invoice' || d.document_type === 'receipt') {
      if (d.purchase_ai_error)
        return `Moje dokumenty, status: ${status} – AI nie odczytało zakupu (${d.purchase_ai_error.slice(0, 120)}); w Faktury → Zakupy, kafelek „Faktury i paragony ze zdjęć” jest przycisk „Odczytaj ponownie”`
      return `Moje dokumenty, status: ${status} – zakup jeszcze nie powstał (odczyt AI w toku albo dokument czeka na decyzję, czy dotyczy firmy)`
    }
    return `Moje dokumenty, status: ${status}`
  }
  return '—'
}

export interface DsResult {
  items: DsItem[]
  total: number
}

/** Filtr + sortowanie (najnowsze dodane najpierw). */
export function selectItems(
  all: DsItem[],
  o: { query?: string | null; from: string; to: string; companyIds?: string[] | null },
): DsResult {
  const items = all
    .filter(it => !o.companyIds || o.companyIds.includes(it.company_id))
    .filter(it => inPeriod(it, o.from, o.to))
    .filter(it => itemMatches(o.query, it))
    .sort((a, b) => added(b).localeCompare(added(a)))
  return { items: items.slice(0, DOC_SEARCH_MAX_ITEMS), total: items.length }
}

/** Tekst wyniku dla modelu: przeszukane firmy, okres, lista z miejscem, statusem i linkiem. */
export function describeItems(
  r: DsResult,
  o: {
    query?: string | null
    from: string
    to: string
    companies: DsCompany[]
    searched: DsCompany[]
    widened?: boolean
    link: (it: DsItem) => string
  },
  t: DsTexts,
): string {
  const names = new Map(o.companies.map(c => [c.id, c.name]))
  const lines = [
    'Stan bazy w chwili pytania (aktualny – ważniejszy niż wcześniejsze wiadomości w rozmowie).',
    `Przeszukane firmy: ${o.searched.map(c => c.name).join(', ') || 'brak'}`,
    `Okres: data wystawienia ALBO data dodania od ${fmtDate(o.from)} do ${fmtDate(o.to)}${o.widened ? ' (rozszerzony, bo w ostatnich miesiącach nic nie pasowało)' : ''}`,
    `Źródła: Faktury → Zakupy (${t.eInvoice}, zdjęcia, paragony, e-mail, także szkice do zatwierdzenia) i Moje dokumenty`,
    o.query ? `Szukane: „${o.query}”` : 'Szukane: wszystko (najnowsze dodane)',
  ]
  if (!r.total) {
    lines.push('Wynik: nic nie znaleziono w żadnej z przeszukanych firm.')
    return lines.join('\n')
  }
  lines.push(
    `Wynik: ${r.total} ${r.total === 1 ? 'pozycja' : 'pozycji'}${r.total > r.items.length ? ` (pokazane ${r.items.length} najnowszych – zawęź frazą albo datami)` : ''}`,
    '',
  )
  r.items.forEach((it, i) => {
    const p = it.purchase
    const d = it.doc
    const kind = d?.document_type
      ? (DOC_KIND[d.document_type] ?? 'Dokument')
      : p?.origin === 'photo'
        ? 'Zakup ze zdjęcia'
        : p?.origin === 'misk'
          ? `Faktura zakupu ${MD_T.sourceLong}`
          : `Faktura zakupu z ${t.eInvoice}`
    const who = p?.seller_name ?? d?.counterparty
    const nip = p?.seller_nip ?? d?.contractor_nip
    const nr = p?.invoice_number ?? d?.number
    const amount = p?.gross ?? d?.amount
    const cur = p?.currency ?? d?.currency ?? t.currency
    const issued = fmtDate(p?.issue_date ?? d?.doc_date)
    const src = d?.source
      ? (SOURCE[d.source] ?? d.source)
      : p?.origin === 'photo'
        ? null
        : p?.origin === 'misk'
          ? MD_T.sourceLabel
          : t.eInvoice
    const head = [
      `${i + 1}. [${names.get(it.company_id) ?? 'firma'}] ${kind}`,
      who ? ` – ${who}${nip ? ` (${t.taxId} ${nip})` : ''}` : '',
      nr ? `, nr ${nr}` : '',
      issued ? `, wystawiony ${issued}` : '',
      `, dodany ${fmtAdded(added(it)) ?? '—'}${src ? ` (${src})` : ''}`,
      amount != null ? `, ${money(amount, cur)} brutto` : '',
    ].join('')
    lines.push(head, `   Gdzie: ${whereText(it, t)}`)
    if (p?.category) lines.push(`   Kategoria kosztu: ${p.category}`)
    if (p?.description) lines.push(`   Opis z odczytu: ${p.description.replace(/\s+/g, ' ').slice(0, 220)}`)
    if (d?.verification_note === t.movedNote)
      lines.push('   Przeniesiony do tej firmy z innej (NIP nabywcy na dokumencie) – jest TYLKO tutaj')
    lines.push(`   Link: ${o.link(it)}`)
  })
  return lines.join('\n')
}

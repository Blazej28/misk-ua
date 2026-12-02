/**
 * Przetargi publiczne: zamiana ogłoszeń z e-Zamówień (BZP) i TED na wiersze tabeli public_tenders.
 * Czyste funkcje (bez sieci i bazy) – testy: tests/tenders-parse.test.ts.
 */
import { categoryForCpv, provinceFromNuts, provinceFromTeryt, provinceFromText } from './catalog'

export interface TenderDocument {
  name: string
  url: string
}

export interface TenderRow {
  source: 'bzp' | 'ted'
  source_id: string
  kind: 'notice' | 'result'
  tender_id: string | null
  title: string
  description: string | null
  buyer_name: string | null
  buyer_city: string | null
  buyer_province: string | null
  buyer_nip: string | null
  order_type: string | null
  cpv_main: string | null
  cpv_codes: string[]
  category: string
  published_at: string
  deadline_at: string | null
  value_amount: number | null
  value_currency: string | null
  wadium_amount: number | null
  below_eu: boolean | null
  notice_url: string | null
  notice_pdf_url: string | null
  procedure_url: string | null
  submission_url: string | null
  documents: TenderDocument[]
  dedupe_key: string
}

export interface TenderResult {
  result_status: string | null
  result_winner: string | null
  result_price: number | null
  result_offers: number | null
  result_min_price: number | null
  result_max_price: number | null
  result_published_at: string
  result_notice_url: string | null
}

/** Ogłoszenie z API e-Zamówień: GET https://ezamowienia.gov.pl/mo-board/api/v1/notice */
export interface BzpNotice {
  orderType?: string | null
  noticeType?: string | null
  noticeNumber?: string | null
  bzpNumber?: string | null
  isTenderAmountBelowEU?: boolean | null
  publicationDate: string
  orderObject?: string | null
  cpvCode?: string | null
  submittingOffersDate?: string | null
  procedureResult?: string | null
  organizationName?: string | null
  organizationCity?: string | null
  organizationProvince?: string | null
  organizationNationalId?: string | null
  tenderId?: string | null
  htmlBody?: string | null
  contractors?: { contractorName?: string | null; contractorCity?: string | null }[] | null
  objectId?: string | null
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', oacute: 'ó', Oacute: 'Ó' }

/** Tekst ogłoszenia bez znaczników HTML, w jednej linii. */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return ''
  return html
    .replace(/<(style|script|header)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n] ?? m)
    .replace(/[\s ]+/g, ' ')
    .trim()
}

const NEXT_FIELD = /\s(?:\d{1,2}\.)+\d{0,2}\)\s|\sSEKCJA\s/

/** Treść pola ogłoszenia BZP po etykiecie (do następnego punktu „N.N.)” albo „SEKCJA”). */
export function bzpField(text: string, label: string, max = 2000): string | null {
  const i = text.indexOf(label)
  if (i < 0) return null
  const rest = text.slice(i + label.length).replace(/^[\s:]+/, '')
  const end = rest.search(NEXT_FIELD)
  const value = (end >= 0 ? rest.slice(0, end) : rest.slice(0, max)).trim()
  return value ? value.slice(0, max) : null
}

const URL_RE = /https?:\/\/[^\s,;"'<>()]+/gi

function cleanUrl(u: string): string {
  return u.replace(/[.)\]]+$/, '')
}

export function firstUrl(text: string | null | undefined): string | null {
  const m = (text ?? '').match(URL_RE)
  return m ? cleanUrl(m[0]) : null
}

/** Kwota zapisana po polsku: „1 234 567,89” albo „798994,69” albo „30 000” → liczba. */
export function parsePlAmount(s: string | null | undefined): number | null {
  if (!s) return null
  let t = s.replace(/[\s ]/g, '')
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
  const n = Number(t)
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null
}

const AMOUNT = '(\\d[\\d\\s\\u00a0.]*(?:,\\d{1,2})?)'

function amountIn(text: string | null, currencies = '(?:PLN|zł|EUR)'): number | null {
  if (!text) return null
  const m = new RegExp(`${AMOUNT}\\s*${currencies}`, 'i').exec(text)
  return m ? parsePlAmount(m[1]) : null
}

/** Linki do plików (SWZ, załączniki) wymienione w treści ogłoszenia. */
export function documentLinks(text: string): TenderDocument[] {
  const out: TenderDocument[] = []
  for (const raw of text.match(URL_RE) ?? []) {
    const url = cleanUrl(raw)
    if (!/\.(pdf|zip|7z|rar|docx?|xlsx?|odt|ods)(\?|$)/i.test(url)) continue
    if (out.some(d => d.url === url)) continue
    out.push({ name: decodeURIComponent(url.split('/').pop()?.split('?')[0] ?? 'dokument').slice(0, 120), url })
  }
  return out.slice(0, 20)
}

export function cpvCodes(text: string | null | undefined): string[] {
  return [...new Set((text ?? '').match(/\b\d{8}\b/g) ?? [])]
}

export function mainCpv(text: string | null | undefined): string | null {
  const m = /\b(\d{8}-\d)\b/.exec(text ?? '') ?? /\b(\d{8})\b/.exec(text ?? '')
  return m ? m[1] : null
}

/** Klucz do wykrywania tego samego przetargu w dwóch źródłach (BZP i TED): znormalizowany tytuł. */
export function dedupeKey(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 140)
}

/** Data z API z 7 cyframi ułamka sekundy → ISO akceptowane przez bazę (najwyżej 6 cyfr). */
export function isoTime(s: string | null | undefined): string | null {
  if (!s) return null
  const t = s.replace(/(\.\d{6})\d+/, '$1')
  return Number.isNaN(Date.parse(t)) ? null : t
}

const ORDER_TYPE: Record<string, string> = { works: 'works', delivery: 'supplies', supplies: 'supplies', services: 'services' }

export const bzpNoticeUrl = (objectId: string | null | undefined) =>
  objectId ? `https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/${objectId}` : null

/** Ogłoszenie o zamówieniu z BZP → wiersz listy przetargów. */
export function parseBzpNotice(n: BzpNotice): TenderRow | null {
  const sourceId = n.bzpNumber || n.noticeNumber
  const published = isoTime(n.publicationDate)
  const title = (n.orderObject ?? '').replace(/^["„”\s]+|["„”\s]+$/g, '').trim()
  if (!sourceId || !published || !title) return null
  const text = htmlToText(n.htmlBody)
  const procedureUrl = firstUrl(bzpField(text, 'Adres strony internetowej prowadzonego postępowania'))
  const submissionUrl = firstUrl(bzpField(text, 'Miejsce składania ofert'))
  const valueText = /(?:Wartość zamówienia|Szacunkowa wartość zamówienia|Wartość szacunkowa)[^:]{0,80}:\s*([^A-Za-ząćęłńóśźż]{1,40}(?:PLN|EUR|zł))/i.exec(text)
  const cpvMain = mainCpv(n.cpvCode)
  const codes = cpvCodes(n.cpvCode)
  return {
    source: 'bzp',
    source_id: sourceId,
    kind: 'notice',
    tender_id: n.tenderId || null,
    title: title.slice(0, 1000),
    description: bzpField(text, 'Krótki opis przedmiotu zamówienia', 1500),
    buyer_name: n.organizationName || null,
    buyer_city: n.organizationCity || null,
    buyer_province: provinceFromTeryt(n.organizationProvince) ?? provinceFromText(bzpField(text, 'Województwo', 40)),
    buyer_nip: n.organizationNationalId || null,
    order_type: ORDER_TYPE[(n.orderType ?? '').toLowerCase()] ?? null,
    cpv_main: cpvMain,
    cpv_codes: codes,
    category: categoryForCpv(cpvMain),
    published_at: published,
    deadline_at: isoTime(n.submittingOffersDate),
    value_amount: valueText ? amountIn(valueText[1]) : null,
    value_currency: valueText ? (/EUR/i.test(valueText[1]) ? 'EUR' : 'PLN') : null,
    wadium_amount: amountIn(bzpField(text, 'Informacje dotyczące wadium', 400), '(?:PLN|zł)'),
    below_eu: n.isTenderAmountBelowEU ?? null,
    notice_url: bzpNoticeUrl(n.objectId),
    notice_pdf_url: null,
    procedure_url: procedureUrl ?? (n.tenderId ? `https://ezamowienia.gov.pl/mp-client/search/list/${n.tenderId}` : null),
    submission_url: submissionUrl,
    documents: documentLinks(text),
    dedupe_key: dedupeKey(title),
  }
}

const RESULT_STATUS: Record<string, string> = { zawarcieUmowy: 'Umowa zawarta' }

/** Ogłoszenie o wyniku postępowania z BZP → kto wygrał, za ile, ile było ofert. */
export function parseBzpResult(n: BzpNotice): TenderResult | null {
  const published = isoTime(n.publicationDate)
  if (!published) return null
  const text = htmlToText(n.htmlBody)
  const winners = (n.contractors ?? []).map(c => c.contractorName?.trim()).filter(Boolean) as string[]
  const offers = Number.parseInt(bzpField(text, 'Liczba otrzymanych ofert lub wniosków', 20) ?? '', 10)
  const raw = n.procedureResult ?? ''
  return {
    result_status: RESULT_STATUS[raw] ?? (/uniewa/i.test(raw) || /zakończył[oa] się unieważnieniem/i.test(text) ? 'Unieważnione' : raw || null),
    result_winner: winners.length ? [...new Set(winners)].join('; ').slice(0, 500) : null,
    result_price:
      amountIn(bzpField(text, 'Cena lub koszt oferty wykonawcy, któremu udzielono zamówienia', 80)) ??
      amountIn(bzpField(text, 'Wartość umowy', 80)),
    result_offers: Number.isFinite(offers) ? offers : null,
    result_min_price: amountIn(bzpField(text, 'Cena lub koszt oferty z najniższą ceną lub kosztem', 80)),
    result_max_price: amountIn(bzpField(text, 'Cena lub koszt oferty z najwyższą ceną lub kosztem', 80)),
    result_published_at: published,
    result_notice_url: bzpNoticeUrl(n.objectId),
  }
}

/** Wynik bez pasującego ogłoszenia na liście → osobny wiersz „rozstrzygnięty” (do podglądu cen rynkowych). */
export function bzpResultRow(n: BzpNotice): TenderRow | null {
  const base = parseBzpNotice({ ...n, submittingOffersDate: null })
  return base ? { ...base, kind: 'result', deadline_at: null, procedure_url: null, submission_url: null, documents: [] } : null
}

/** Ogłoszenie z API TED: POST https://api.ted.europa.eu/v3/notices/search */
export type TedNotice = Record<string, unknown>

function strings(v: unknown): string[] {
  if (v == null) return []
  if (typeof v === 'string') return [v]
  if (typeof v === 'number') return [String(v)]
  if (Array.isArray(v)) return v.flatMap(strings)
  if (typeof v === 'object') return Object.values(v as Record<string, unknown>).flatMap(strings)
  return []
}

/** Pole wielojęzyczne TED: najpierw polski, potem dowolny inny. */
function lang(v: unknown): string | null {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>
    const pl = strings(o.pol ?? o.POL)
    if (pl.length) return pl[0]
  }
  return strings(v)[0] ?? null
}

function numbers(v: unknown): number[] {
  return strings(v)
    .map(s => Number(s))
    .filter(n => Number.isFinite(n) && n > 0)
}

/** TED podaje daty jako „2026-12-30+01:00” (i osobno godzinę „10:00:00+01:00”). */
export function tedDate(date: string | null | undefined, time?: string | null): string | null {
  if (!date) return null
  const m = /^(\d{4}-\d{2}-\d{2})(Z|[+-]\d{2}:\d{2})?$/.exec(date.trim())
  if (!m) return isoTime(date)
  const tm = time ? /^(\d{2}:\d{2}(?::\d{2})?)(Z|[+-]\d{2}:\d{2})?$/.exec(time.trim()) : null
  const clock = tm ? (tm[1].length === 5 ? `${tm[1]}:00` : tm[1]) : '23:59:59'
  const iso = `${m[1]}T${clock}${tm?.[2] ?? m[2] ?? '+01:00'}`
  return Number.isNaN(Date.parse(iso)) ? null : new Date(iso).toISOString()
}

const TED_NATURE: Record<string, string> = { works: 'works', supplies: 'supplies', services: 'services' }

export function parseTedNotice(n: TedNotice): TenderRow | null {
  const id = strings(n['publication-number'])[0]
  const rawTitle = lang(n['title-proc']) ?? lang(n['notice-title'])?.split(' – ').slice(2).join(' – ') ?? lang(n['notice-title'])
  const title = rawTitle?.trim()
  const published = tedDate(strings(n['publication-date'])[0])
  if (!id || !title || !published) return null
  const dates = strings(n['deadline-receipt-tender-date-lot'])
  const times = strings(n['deadline-receipt-tender-time-lot'])
  const deadlines = dates.map((d, i) => tedDate(d, times[i] ?? times[0])).filter(Boolean) as string[]
  deadlines.sort()
  const cpv = [...new Set(strings(n['classification-cpv']).filter(c => /^\d{8}$/.test(c)))]
  const nuts = strings(n['place-of-performance']).find(c => /^PL\d{2}/i.test(c))
  const procValue = numbers(n['estimated-value-proc'])
  const lotValues = numbers(n['estimated-value-lot'])
  const value = procValue[0] ?? (lotValues.length ? lotValues.reduce((a, b) => a + b, 0) : null)
  const currency = strings(procValue.length ? n['estimated-value-cur-proc'] : n['estimated-value-cur-lot'])[0] ?? null
  const links = (n.links ?? {}) as Record<string, Record<string, string>>
  const pdf = links.pdf?.POL ?? links.pdf?.ENG ?? null
  const html = links.html?.POL ?? links.html?.ENG ?? null
  const procedureUrl = strings(n['document-url-lot'])[0] ?? null
  return {
    source: 'ted',
    source_id: id,
    kind: 'notice',
    tender_id: strings(n['procedure-identifier'])[0] ?? null,
    title: title.slice(0, 1000),
    description: lang(n['description-proc'])?.slice(0, 1500) ?? null,
    buyer_name: lang(n['buyer-name']),
    buyer_city: lang(n['buyer-city']),
    buyer_province: provinceFromNuts(nuts),
    buyer_nip: null,
    order_type: TED_NATURE[strings(n['contract-nature'])[0] ?? ''] ?? null,
    cpv_main: cpv[0] ?? null,
    cpv_codes: cpv,
    category: categoryForCpv(cpv[0]),
    published_at: published,
    deadline_at: deadlines[0] ?? null,
    value_amount: value != null ? Math.round(value * 100) / 100 : null,
    value_currency: value != null ? (currency ?? 'PLN') : null,
    wadium_amount: null,
    below_eu: false,
    notice_url: html,
    notice_pdf_url: pdf,
    procedure_url: procedureUrl,
    submission_url: strings(n['submission-url-lot'])[0] ?? procedureUrl,
    documents: pdf ? [{ name: 'Ogłoszenie TED (PDF)', url: pdf }] : [],
    dedupe_key: dedupeKey(title),
  }
}

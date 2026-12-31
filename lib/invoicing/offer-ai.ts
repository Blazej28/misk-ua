import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { unzipSync, strFromU8 } from 'fflate'
import { z } from 'zod'
import { recordAiTokens } from '@/lib/billing/usage'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { decodeText } from '@/lib/import/text'
import { cleanNip } from './validators'
import { calcCosting, round2, type ItemCosting, type OfferCosting } from './costing'
import { cleanMatch, normalizePhrase, synonymIndex, synonymsByProduct } from './offer-match'
import { offerFieldsFromBody, type CatalogProduct, type InquiryDraft, type OfferItem } from './offers'

export { inquiryDraftSummary, looksLikeOfferRequest, type InquiryDraft } from './offers'
import { appBaseUrl, insertOffer } from './offer-store'
import { expandEmailFile, isEmailFile, MSG_MIME, TNEF_MIME } from './inquiry-email'
import { withCompany } from '@/lib/company-link'
import { AI_MODELS } from '@/lib/ai/models'
import { limitPdfPages, pagesNote, pagesPrompt } from '@/lib/pdf/limit-pages'
import { todayInCountry } from '@/lib/today'

/**
 * Oferta z zapytania ofertowego: treść e-maila i/lub załącznik (PDF, zdjęcie, Word, Excel, tekst)
 * → AI rozpoznaje klienta i zakres prac, dopasowuje pozycje do cennika firmy (ilości, jednostki)
 * → powstaje SZKIC oferty. Pozycje spoza cennika mają cenę 0 i dopisek „do wyceny”.
 * Nic nie idzie do klienta: użytkownik sprawdza szkic i sam drukuje / wysyła ofertę.
 */

const MODELS = [process.env.OFFER_AI_MODEL, AI_MODELS.smart, process.env.DOCUMENT_AI_MODEL, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)
const MAX_BYTES = 20 * 1024 * 1024
/** Łącznie wszystkie załączniki jednego zapytania */
export const MAX_TOTAL_BYTES = 30 * 1024 * 1024
export const MAX_FILES = 10
const MAX_PDF_PAGES = 15
const MAX_TEXT = 40_000
const MAX_CATALOG = 600
/** Odpowiedź dla przedmiaru ze 150+ pozycjami */
const MAX_OUTPUT_TOKENS = 24_000
/** Łączny czas na odczyt (trasa API ma 300 s) */
const READ_BUDGET_MS = 270_000

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const DIRECT = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const TEXTUAL = ['text/plain', 'text/csv', 'message/rfc822', 'text/html']
export const INQUIRY_FILE_TYPES = [...DIRECT, DOCX, XLSX, ...TEXTUAL, MSG_MIME, TNEF_MIME]
export const INQUIRY_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.txt,.csv,.eml,.msg,.dat,.html'

const BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  docx: DOCX,
  xlsx: XLSX,
  txt: 'text/plain',
  csv: 'text/csv',
  eml: 'message/rfc822',
  msg: MSG_MIME,
  dat: TNEF_MIME,
  html: 'text/html',
  htm: 'text/html',
}

/** Typ pliku z nagłówka albo (gdy przeglądarka/WhatsApp go nie podał) z rozszerzenia. */
export function inquiryMime(mime: string | null | undefined, fileName?: string | null): string | null {
  const m = (mime ?? '').toLowerCase().split(';')[0].trim().replace('image/jpg', 'image/jpeg')
  if (INQUIRY_FILE_TYPES.includes(m)) return m
  const ext = (fileName ?? '').toLowerCase().split('.').pop() ?? ''
  return BY_EXT[ext] ?? null
}

const xmlText = (s: string) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, '&')

/** Tekst z pliku Word (.docx): akapity i wiersze tabel w osobnych liniach. */
export function docxText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: f => f.name === 'word/document.xml' })
  const xml = files['word/document.xml'] ? strFromU8(files['word/document.xml']) : ''
  return xmlText(xml.replace(/<\/w:tc>/g, '\t').replace(/<\/w:p>|<w:br\/>/g, '\n'))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Tekst z arkusza Excel (.xlsx): każdy wiersz w linii, komórki rozdzielone tabulatorem. */
export function xlsxText(bytes: Uint8Array): string {
  // Arkusze z różnych programów (Excel, kosztorysy, eksporty .NET) mają różne nazwy plików i prefiksy tagów (np. <x:row>)
  const isShared = (n: string) => /^xl\/sharedstrings\.xml$/i.test(n)
  const isSheet = (n: string) => /^xl\/worksheets\/[^/]+\.xml$/i.test(n)
  const files = unzipSync(bytes, { filter: f => isShared(f.name) || isSheet(f.name) })
  const shared: string[] = []
  const ssName = Object.keys(files).find(isShared)
  const ss = ssName ? strFromU8(files[ssName]) : ''
  for (const m of ss.matchAll(/<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g))
    shared.push(xmlText(m[1].replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '')))
  const sheets = Object.keys(files)
    .filter(isSheet)
    .sort((a, b) => Number(a.match(/\d+/)?.[0] ?? 0) - Number(b.match(/\d+/)?.[0] ?? 0) || a.localeCompare(b))
  const out: string[] = []
  for (const name of sheets) {
    const xml = strFromU8(files[name])
    for (const row of xml.matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
      const cells: string[] = []
      for (const c of row[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const attrs = c[1]
        const body = c[2] ?? ''
        const v = body.match(/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1]
        let val = ''
        if (/\bt="s"/.test(attrs) && v !== undefined) val = shared[Number(v)] ?? ''
        else if (/\bt="inlineStr"/.test(attrs)) val = xmlText(body)
        else if (v !== undefined)
          val = xmlText(v)
            .replace(/^(-?\d+\.\d*?)0{6,}\d$/, '$1')
            .replace(/\.$/, '')
        cells.push(val.trim())
      }
      while (cells.length && !cells[cells.length - 1]) cells.pop()
      if (cells.length) out.push(cells.join('\t'))
    }
    out.push('')
  }
  return out.join('\n').trim()
}

/** Tekst z pliku do przekazania modelowi (PDF i zdjęcia idą do modelu bezpośrednio, więc tu null). */
export function inquiryFileText(bytes: Uint8Array, mime: string): string | null {
  if (mime === DOCX) return docxText(bytes)
  if (mime === XLSX) return xlsxText(bytes)
  if (TEXTUAL.includes(mime)) {
    const t = decodeText(bytes)
    return mime === 'text/html'
      ? xmlText(t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/p>|<\/tr>|<\/div>/gi, '\n'))
      : t
  }
  return null
}

const num = z.preprocess(
  v => (typeof v === 'string' ? Number(v.replace(/\s/g, '').replace(',', '.')) : v),
  z.number().finite(),
)

const Ai = z.object({
  is_inquiry: z.boolean().catch(true),
  title: z.string().nullish().catch(null),
  buyer: z
    .object({
      name: z.string().nullish().catch(null),
      nip: z.string().nullish().catch(null),
      address: z.string().nullish().catch(null),
      postal_code: z.string().nullish().catch(null),
      city: z.string().nullish().catch(null),
      email: z.string().nullish().catch(null),
      phone: z.string().nullish().catch(null),
    })
    .nullish()
    .catch(null),
  items: z
    .array(
      z.object({
        catalog: z.string().nullish().catch(null),
        source_text: z.string().nullish().catch(null),
        match_pct: num.nullish().catch(null),
        alternatives: z
          .array(z.object({ catalog: z.string().nullish().catch(null), match_pct: num.nullish().catch(null) }))
          .nullish()
          .catch(null),
        name: z.string().catch(''),
        unit: z.string().nullish().catch(null),
        quantity: num.nullish().catch(null),
        note: z.string().nullish().catch(null),
      }),
    )
    .catch([]),
  notes: z.string().nullish().catch(null),
  missing: z.string().nullish().catch(null),
  confidence: z.number().min(0).max(1).catch(0.5),
})
export type InquiryAiRaw = z.infer<typeof Ai>

export interface InquiryReading {
  is_inquiry: boolean
  title: string | null
  buyer: {
    name: string | null
    nip: string | null
    address: string | null
    postal_code: string | null
    city: string | null
    email: string | null
    phone: string | null
  }
  items: OfferItem[]
  matched: number
  to_price: number
  notes: string | null
  missing: string | null
  confidence: number
  /** Procenty kalkulacji firmy (gdy ma kalkulację cen z kosztów) */
  costing?: OfferCosting | null
}

/** Składniki kalkulacji z pozycji cennika (gdy ma rozpisane koszty). */
function productItemCosting(p: CatalogProduct): ItemCosting | null {
  if (p.cost_labor == null && p.cost_aux_material == null && p.cost_base_material == null) return null
  const v = (x: number | null | undefined) => String(Number(x ?? 0))
  return {
    base: v(p.cost_base_material),
    aux: v(p.cost_aux_material),
    labor: v(p.cost_labor),
    kit_id: p.kit_id ?? null,
  }
}

/** Krótki identyfikator pozycji cennika w treści dla modelu (P1, P2…), żeby nie zgadywał długich UUID. */
const catalogKey = (i: number) => `P${i + 1}`

export function catalogForPrompt(catalog: CatalogProduct[], synonyms?: Map<string, string[]>): string {
  return catalog
    .slice(0, MAX_CATALOG)
    .map((p, i) => {
      const known = synonyms?.get(p.id)
      return [
        catalogKey(i),
        p.name,
        p.unit,
        `${Number(p.net_price).toFixed(2)} грн netto`,
        p.category ?? '',
        p.description ?? '',
        known?.length ? `znane sformułowania klientów: ${known.map(k => `„${k.slice(0, 160)}”`).join('; ')}` : '',
      ]
        .filter(Boolean)
        .join(' | ')
    })
    .join('\n')
}

export const inquiryPrompt = (
  company: { name: string; nip: string | null },
  catalog: CatalogProduct[],
  synonyms?: Map<string, string[]>,
) => `Jesteś asystentem firmy wykonawczej (budowlano-wykończeniowej) "${company.name}"${company.nip ? `, NIP ${company.nip}` : ''}.
Klient przysłał zapytanie ofertowe (e-mail i/lub załącznik: opis prac, przedmiar, kosztorys, rzut, zdjęcie notatki). Przygotuj z niego pozycje oferty.

CENNIK NASZEJ FIRMY (kod | nazwa | jednostka | cena | kategoria | opis):
${catalog.length ? catalogForPrompt(catalog, synonyms) : '(cennik jest pusty)'}

Zasady:
- Każdą pracę / materiał z zapytania dopasuj do pozycji cennika o tym samym zakresie (wpisz jej kod w "catalog"). Gdy w cenniku nie ma odpowiednika, "catalog": null i krótka nazwa pracy po polsku.
- "source_text": treść punktu z zapytania dosłownie, tak jak napisał klient (bez skracania i poprawiania), bez numeru porządkowego.
- "match_pct": trafność dopasowania 0–100 (100 = ten sam zakres prac; 70 = podobna praca, inny wariant, np. inna wysokość cokołu albo format płytki; poniżej 50 = tylko pokrewna). Uwzględnij „znane sformułowania klientów”.
- "alternatives": do 2 innych pozycji cennika, które też mogą pasować, z trafnością (od najlepszej), albo [] gdy brak albo gdy match_pct ≥ 90.
- Bądź zwięzły: "note" tylko gdy coś liczyłeś albo czegoś brakuje, inaczej null. Przy długim przedmiarze ważniejsze są wszystkie pozycje niż uwagi.
- Zachowaj kolejność pozycji dokładnie taką jak w zapytaniu (od góry do dołu, załącznik po załączniku) – nie grupuj i nie sortuj. Gdy zapytanie ma ponumerowane punkty (przedmiar, kosztorys), każdy punkt to osobna pozycja w tej samej kolejności.
- Ilość podaj w jednostce pozycji cennika (np. m², mb, szt., godz.). Jeśli zapytanie podaje wymiary, policz ilość (np. ściany 2,5 m × 12 mb = 30 m²). Gdy ilości nie da się ustalić, quantity: 1 i napisz to w "note".
- Klient to nadawca zapytania (osoba albo firma), NIE nasza firma. Jeśli w e-mailu jest stopka z danymi, użyj jej.
- Nie wymyślaj prac, których klient nie chce. Nie podawaj cen — ceny weźmiemy z cennika.

Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{
 "is_inquiry": czy to zapytanie o wykonanie prac / wycenę (true/false),
 "title": krótki tytuł oferty, np. "Remont łazienki, ul. Lipowa 5, Gdańsk",
 "buyer": { "name", "nip" (tylko jeśli podany), "address" (ulica i numer), "postal_code", "city", "email", "phone" } — brak danych to null,
 "items": [{ "catalog": kod z cennika albo null, "source_text": treść punktu z zapytania, "match_pct": 0–100, "alternatives": [{ "catalog": kod, "match_pct": 0–100 }], "name": nazwa pracy, "unit": jednostka, "quantity": liczba, "note": krótka uwaga (np. sposób wyliczenia ilości) albo null }],
 "notes": uwagi klienta ważne dla oferty (termin, materiały po czyjej stronie, dostęp) w 1–3 zdaniach albo null,
 "missing": czego brakuje do pełnej wyceny (np. "brak wymiarów kuchni") albo null,
 "confidence": pewność od 0 do 1
}`

const str = (s: string | null | undefined, max = 300) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return v || null
}

/** Najczęstsza stawka VAT w cenniku (dla pozycji spoza cennika), inaczej 8% (usługi remontowe w mieszkaniach). */
export function defaultVat(catalog: CatalogProduct[]): string {
  const count = new Map<string, number>()
  for (const p of catalog) count.set(p.vat_rate, (count.get(p.vat_rate) ?? 0) + 1)
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '20'
}

/** Odpowiedź modelu → pozycje oferty z cenami z cennika. */
export function toInquiryReading(
  ai: InquiryAiRaw,
  catalog: CatalogProduct[],
  ourNip?: string | null,
  opts?: { synonyms?: Map<string, string>; costing?: OfferCosting | null },
): InquiryReading {
  const byKey = new Map(catalog.slice(0, MAX_CATALOG).map((p, i) => [catalogKey(i), p]))
  const byId = new Map(catalog.map(p => [p.id, p]))
  const keyOf = (k: string | null | undefined) => (k ? byKey.get(k.trim().toUpperCase()) : undefined)
  const vat = defaultVat(catalog)
  const items: OfferItem[] = []
  let matched = 0
  let toPrice = 0
  for (const it of ai.items.slice(0, 200)) {
    const source = str(it.source_text, 1000)
    // Zapamiętane sformułowanie (zaakceptowane wcześniej) wygrywa z wyborem modelu
    const rememberedId = source ? opts?.synonyms?.get(normalizePhrase(source)) : undefined
    const remembered = rememberedId ? byId.get(rememberedId) : undefined
    const p = remembered ?? keyOf(it.catalog)
    const qty =
      typeof it.quantity === 'number' && it.quantity > 0 && it.quantity < 1e7
        ? Math.round(it.quantity * 1000) / 1000
        : 1
    const note = str(it.note, 300)
    const alternatives = (it.alternatives ?? [])
      .map(a => ({ p: keyOf(a.catalog), pct: a.match_pct }))
      .filter((a): a is { p: CatalogProduct; pct: number | null | undefined } => !!a.p && a.p.id !== p?.id)
      .filter((a, i, arr) => arr.findIndex(b => b.p.id === a.p.id) === i)
      .slice(0, 2)
      .map(a => ({ product_id: a.p.id, name: a.p.name, pct: a.pct ?? 0 }))
    const match = source
      ? cleanMatch({
          source_text: source,
          product_id: p?.id ?? null,
          product_name: p?.name ?? null,
          pct: remembered ? 100 : p ? (it.match_pct ?? 50) : 0,
          alternatives,
          accepted: !!remembered,
          remembered: !!remembered,
        })
      : null
    if (p) {
      matched++
      const costing = opts?.costing ? productItemCosting(p) : null
      items.push({
        product_id: p.id,
        // Treść punktu z zapytania zostaje (gdy jest), parametry z pozycji cennika
        name: source ?? p.name,
        description: [source && source !== p.name ? null : p.description, note].filter(Boolean).join(' · ') || null,
        unit: p.unit,
        quantity: String(qty),
        unit_price: String(
          costing && opts?.costing ? round2(calcCosting(costing, opts.costing).price) : Number(p.net_price),
        ),
        discount_pct: '0',
        vat_rate: p.vat_rate,
        ...(costing ? { costing } : {}),
        ...(match ? { match } : {}),
      })
    } else {
      const name = source ?? str(it.name, 500)
      if (!name) continue
      toPrice++
      items.push({
        product_id: null,
        name,
        description: ['DO WYCENY: brak w cenniku', note].filter(Boolean).join(' · '),
        unit: str(it.unit, 20) ?? 'szt.',
        quantity: String(qty),
        unit_price: '0',
        discount_pct: '0',
        vat_rate: vat,
        ...(match ? { match } : {}),
      })
    }
  }
  const b = ai.buyer ?? {}
  const nip = cleanNip(b.nip)
  return {
    is_inquiry: ai.is_inquiry,
    title: str(ai.title, 200),
    buyer: {
      name: str(b.name),
      nip: hasTaxIdLength(nip) && nip !== cleanNip(ourNip) ? nip : null,
      address: str(b.address),
      postal_code: str(b.postal_code, 10),
      city: str(b.city, 100),
      email: str(b.email, 200),
      phone: str(b.phone, 40),
    },
    items,
    matched,
    to_price: toPrice,
    notes: str(ai.notes, 1000),
    missing: str(ai.missing, 300),
    confidence: ai.confidence,
    costing: opts?.costing ?? null,
  }
}

const safeJson = (s: string): unknown => {
  try {
    return JSON.parse(s)
  } catch {
    return undefined
  }
}

/**
 * Ucięta odpowiedź (długi przedmiar przekroczył limit tokenów): zostawia pozycje do ostatniej pełnej
 * i domyka JSON. Zwraca null, gdy nie da się nic uratować.
 */
export function repairTruncatedJson(text: string): unknown {
  const start = text.indexOf('{')
  if (start < 0) return undefined
  const src = text.slice(start)
  // Pozycje, po których obiekt/tablica jest kompletny (poza napisami), i stos otwartych nawiasów w tym miejscu
  let inStr = false
  let esc = false
  const stack: string[] = []
  let best: { at: number; stack: string[] } | null = null
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === '{' || ch === '[') stack.push(ch === '{' ? '}' : ']')
    else if (ch === '}' || ch === ']') {
      stack.pop()
      if (!stack.length) return safeJson(src.slice(0, i + 1))
      best = { at: i + 1, stack: [...stack] }
    }
  }
  if (!best) return undefined
  return safeJson(src.slice(0, best.at) + best.stack.reverse().join(''))
}

function parse(text: string): { ai: InquiryAiRaw; truncated: boolean } | null {
  const m = text.match(/\{[\s\S]*\}/)
  let json = m ? safeJson(m[0]) : undefined
  let truncated = false
  if (json === undefined) {
    json = repairTruncatedJson(text)
    truncated = json !== undefined
  }
  if (!json || typeof json !== 'object') return null
  const r = Ai.safeParse(json)
  return r.success ? { ai: r.data, truncated } : null
}

export async function loadCatalog(companyId: string): Promise<CatalogProduct[]> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('invoice_products')
    .select('*')
    .eq('company_id', companyId)
    .eq('active', true)
    .order('name')
    .limit(MAX_CATALOG)
  return (data ?? []) as CatalogProduct[]
}

export interface InquiryFile {
  bytes: Uint8Array
  mime: string
  name?: string | null
}

type FilePart =
  { type: 'file'; data: Uint8Array; mediaType: string } | { type: 'image'; image: Uint8Array; mediaType: string }

/** Czyta zapytanie ofertowe. Nigdy nie rzuca: przy błędzie zwraca { error }. */
export async function readInquiry(opts: {
  text?: string | null
  /** Jeden załącznik (WhatsApp, starsze wywołania) */
  file?: InquiryFile | null
  /** Kilka załączników naraz (np. e-mail z przedmiarem i rzutem) */
  files?: InquiryFile[] | null
  company: { name: string; nip: string | null }
  companyId: string
  catalog: CatalogProduct[]
  /** Zapamiętane sformułowania (zaakceptowane dopasowania) i kalkulacja firmy */
  synonyms?: { product_id: string; phrase: string }[]
  costing?: OfferCosting | null
}): Promise<InquiryReading | { error: string }> {
  const text = (opts.text ?? '').trim().slice(0, 20_000)
  const given = [...(opts.files ?? []), ...(opts.file ? [opts.file] : [])]
  if (given.length > MAX_FILES) return { error: `Dodaj najwyżej ${MAX_FILES} załączników naraz` }
  if (given.reduce((s, f) => s + f.bytes.length, 0) > MAX_TOTAL_BYTES)
    return { error: 'Załączniki razem mogą mieć najwyżej 30 MB' }
  const fileParts: FilePart[] = []
  const fileTexts: string[] = []
  // Pliki przeczytane tylko do pewnej strony – trafiają do „Do uzupełnienia” w szkicu
  const unread: string[] = []
  let textBudget = MAX_TEXT
  // Całe e-maile (.msg z Outlooka, .eml): treść do tekstu, załączniki jak osobno dodane pliki
  const files: InquiryFile[] = []
  const skipped: string[] = []
  for (const f of given) {
    if (!isEmailFile(f)) {
      files.push(f)
      continue
    }
    try {
      const e = await expandEmailFile(f, inquiryMime)
      const t = e.text.trim().slice(0, Math.max(0, textBudget))
      textBudget -= t.length
      if (t) fileTexts.push(`\n\n${t}`)
      files.push(...e.attachments)
      skipped.push(...e.skipped)
    } catch (err) {
      console.error('[offer-ai] e-mail', f.name, err instanceof Error ? err.message : err)
      return {
        error: `Nie udało się otworzyć e-maila „${f.name ?? 'wiadomość'}”. Zapisz go ponownie z Outlooka albo dodaj treść i załączniki osobno.`,
      }
    }
  }
  // Załączniki z e-maili ponad limit (liczba, rozmiar) pomijamy z informacją zamiast przerywać
  let total = 0
  const kept = files.filter(f => {
    const fits = f.bytes.length <= MAX_BYTES && total + f.bytes.length <= MAX_TOTAL_BYTES
    if (!fits || files.indexOf(f) >= MAX_FILES * 2) {
      skipped.push(f.name ?? 'załącznik')
      return false
    }
    total += f.bytes.length
    return true
  })
  files.splice(0, files.length, ...kept)
  if (skipped.length)
    fileTexts.push(`\n\n(Pominięte załączniki e-maila, nieczytelne dla AI albo ponad limit: ${skipped.join(', ')})`)
  for (const f of files) {
    const label = f.name ? `„${f.name}”` : `nr ${files.indexOf(f) + 1}`
    if (f.bytes.length > MAX_BYTES) return { error: `Plik ${label} jest za duży (limit 20 MB)` }
    if (!INQUIRY_FILE_TYPES.includes(f.mime))
      return {
        error: `Plik ${label}: dodaj go jako PDF, zdjęcie, Word (.docx), Excel (.xlsx), e-mail (.msg, .eml) albo plik tekstowy`,
      }
    try {
      if (f.mime === 'application/pdf') {
        const cut = await limitPdfPages(f.bytes, MAX_PDF_PAGES)
        fileParts.push({ type: 'file', data: cut.bytes, mediaType: f.mime })
        const note = pagesNote(cut, label)
        if (note) {
          unread.push(note)
          fileTexts.push(`\n\nZAŁĄCZNIK ${label}:${pagesPrompt(cut)}`)
        }
      } else if (f.mime.startsWith('image/')) fileParts.push({ type: 'image', image: f.bytes, mediaType: f.mime })
      else {
        const t = (inquiryFileText(f.bytes, f.mime) ?? '').trim().slice(0, Math.max(0, textBudget))
        textBudget -= t.length
        if (t) fileTexts.push(`\n\nZAŁĄCZNIK ${label}:\n${t}`)
      }
    } catch (e) {
      console.error('[offer-ai] plik', f.mime, e instanceof Error ? e.message : e)
      return {
        error: `Nie udało się otworzyć pliku ${label}. Sprawdź, czy nie jest uszkodzony albo zabezpieczony hasłem.`,
      }
    }
  }
  if (!text && !fileParts.length && !fileTexts.length) {
    return {
      error: files.length
        ? 'Załącznik jest pusty: nie znalazłem w nim tekstu'
        : 'Wklej treść zapytania albo dodaj załącznik',
    }
  }

  const parts = [
    inquiryPrompt(opts.company, opts.catalog, synonymsByProduct(opts.synonyms ?? [])),
    text ? `\n\nTREŚĆ ZAPYTANIA (e-mail):\n${text}` : '',
    ...fileTexts,
  ].join('')

  // Długi przedmiar to długa odpowiedź: duży limit tokenów i wspólny budżet czasu dla wszystkich modeli
  const deadline = Date.now() + READ_BUDGET_MS
  let lastError: 'ai' | 'parse' = 'parse'
  for (const model of MODELS) {
    const left = deadline - Date.now()
    if (left < 20_000) break
    try {
      await assertAiBudget(opts.companyId)
      const {
        text: out,
        usage,
        finishReason,
      } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(left),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        messages: [{ role: 'user', content: [...fileParts, { type: 'text' as const, text: parts }] }],
      })
      await recordAiTokens({ companyId: opts.companyId, source: 'offers', model: String(model), usage })
      const parsed = parse(out)
      if (parsed) {
        const reading = toInquiryReading(parsed.ai, opts.catalog, opts.company.nip, {
          synonyms: synonymIndex(opts.synonyms ?? []),
          costing: opts.costing,
        })
        if (parsed.truncated || finishReason === 'length') {
          const more = `Zapytanie ma więcej pozycji niż AI odczytało za jednym razem (w szkicu ${reading.items.length}). Dopisz brakujące pozycje.`
          reading.missing = [reading.missing, more].filter(Boolean).join(' ')
        }
        if (unread.length) reading.missing = [...unread, reading.missing].filter(Boolean).join(' ')
        return reading
      }
      console.error('[offer-ai]', model, 'nieczytelna odpowiedź', finishReason, out.length, out.slice(0, 200))
      lastError = 'parse'
    } catch (e) {
      console.error('[offer-ai]', model, e instanceof Error ? e.message : e)
      lastError = 'ai'
    }
  }
  return {
    error:
      lastError === 'ai'
        ? 'Nie udało się odczytać zapytania: AI nie odpowiedziało na czas. Spróbuj ponownie za chwilę.'
        : 'Nie udało się odczytać zapytania. Spróbuj ponownie albo podziel duży przedmiar na mniejsze pliki.',
  }
}

/** Szkic oferty z odczytanego zapytania (status „Szkic”, ważna 30 dni). */
export async function createOfferFromInquiry(opts: {
  companyId: string
  userId: string
  reading: InquiryReading
}): Promise<InquiryDraft | { error: string }> {
  const r = opts.reading
  const today = todayInCountry()
  const valid = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
  const notes = [
    r.notes,
    r.missing ? `Do uzupełnienia: ${r.missing}` : null,
    'Szkic przygotowany automatycznie z zapytania (AI). Sprawdź ilości, ceny i pozycje „DO WYCENY” przed wysłaniem.',
  ]
    .filter(Boolean)
    .join('\n')
  const fields = offerFieldsFromBody({
    title: r.title,
    status: 'draft',
    issue_date: today,
    valid_until: valid,
    buyer_name: r.buyer.name,
    buyer_nip: r.buyer.nip,
    buyer_address: r.buyer.address,
    buyer_postal_code: r.buyer.postal_code,
    buyer_city: r.buyer.city,
    buyer_email: r.buyer.email,
    buyer_phone: r.buyer.phone,
    notes,
    items: r.items,
    ...(r.costing ? { costing: r.costing } : {}),
  })
  if ('error' in fields) return { error: fields.error as string }
  const saved = await insertOffer(opts.companyId, opts.userId, fields)
  if ('error' in saved)
    return { error: saved.missingTable ? 'Brak tabeli ofert w bazie (skrypt SQL 061)' : saved.error }
  return {
    id: saved.id,
    number: saved.number,
    link: withCompany(`${appBaseUrl()}/invoices/offers/${saved.id}`, opts.companyId),
    buyer: r.buyer.name,
    items: r.items.length,
    matched: r.matched,
    to_price: r.to_price,
    net_total: Number(fields.net_total ?? 0),
    gross_total: Number(fields.gross_total ?? 0),
    missing: r.missing,
  }
}

import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { z } from 'zod'
import { round2 } from '@/lib/utils'

/**
 * Faktura zakupowa / paragon ze zdjęcia (WhatsApp, „Moje dokumenty”) → faktura zakupowa jak z KSeF — część bez serwera.
 *
 * AI czyta dokument (sprzedawca, pozycje, kwoty, sposób zapłaty) i proponuje opis: krótki opis zakupu,
 * kategorię kosztu i projekt (tylko z list firmy). Z odczytu budujemy XML w strukturze FA (ten sam, który
 * czyta podgląd faktury, podział na pozycje, materiały i magazyn), więc zdjęcie opisuje się tak samo jak faktura z KSeF.
 */

/**
 * Kwota z tekstu w każdym zapisie: „1 005,29” (PL), „1.234,56” (DE/CZ), „1,234.56” (EN), „€ 12,50”.
 * Przy obu separatorach ostatni jest dziesiętny; jeden przecinek albo jedna kropka to część dziesiętna
 * (np. „1,250 kg”), kilka takich samych to separatory tysięcy („1.250.000”).
 */
export function parseAmount(v: unknown): unknown {
  if (typeof v !== 'string') return v
  let t = v.replace(/[\s\u00a0\u202f']/g, '').replace(/[^\d.,-]/g, '')
  const last = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'))
  if (t.includes(',') && t.includes('.')) t = `${t.slice(0, last).replace(/[.,]/g, '')}.${t.slice(last + 1)}`
  else {
    const sep = t.includes(',') ? ',' : '.'
    const parts = t.split(sep)
    t = parts.length > 2 ? parts.join('') : parts.join('.')
  }
  return t === '' || t === '-' ? NaN : Number(t)
}
const num = z.preprocess(parseAmount, z.number().finite())

export const PurchaseAi = z.object({
  is_purchase: z.boolean().catch(true),
  doc_kind: z.enum(['invoice', 'simplified', 'receipt']).catch('invoice'),
  number: z.string().nullish().catch(null),
  /** Numery dokumentów wydania WZ, na podstawie których wystawiono fakturę */
  wz: z.array(z.string()).nullish().catch(null),
  issue_date: z.string().nullish().catch(null),
  sale_date: z.string().nullish().catch(null),
  due_date: z.string().nullish().catch(null),
  seller_name: z.string().nullish().catch(null),
  seller_nip: z.string().nullish().catch(null),
  seller_address: z.string().nullish().catch(null),
  seller_country: z.string().nullish().catch(null),
  seller_vat_id: z.string().nullish().catch(null),
  reverse_charge: z.boolean().nullish().catch(null),
  buyer_name: z.string().nullish().catch(null),
  buyer_nip: z.string().nullish().catch(null),
  payment_method: z.enum(['cash', 'card', 'mobile', 'transfer', 'other']).nullish().catch(null),
  paid: z.boolean().nullish().catch(null),
  paid_date: z.string().nullish().catch(null),
  prices: z.enum(['net', 'gross']).catch('gross'),
  items: z
    .array(
      z.object({
        name: z.string().nullish().catch(null),
        unit: z.string().nullish().catch(null),
        quantity: num.nullish().catch(null),
        unit_price: num.nullish().catch(null),
        vat_rate: z.union([z.number(), z.string()]).nullish().catch(null),
        value: num.nullish().catch(null),
      }),
    )
    .catch([]),
  net_total: num.nullish().catch(null),
  vat_total: num.nullish().catch(null),
  gross_total: num.nullish().catch(null),
  currency: z.string().nullish().catch(null),
  summary: z.string().nullish().catch(null),
  category: z.string().nullish().catch(null),
  project: z.string().nullish().catch(null),
  project_reason: z.string().nullish().catch(null),
  confidence: num.catch(0),
  note: z.string().nullish().catch(null),
})
export type PurchaseAiRaw = z.infer<typeof PurchaseAi>

export interface PromptProject {
  name: string
  hint?: string | null
}

export function purchasePrompt(opts: {
  company: { name: string; nip: string | null }
  categories: string[]
  projects: PromptProject[]
  hint?: string | null
}): string {
  const cats = opts.categories.length
    ? `\nKATEGORIE KOSZTÓW firmy (wybierz dokładnie jedną nazwę z listy albo null):\n${opts.categories.map(c => `- ${c}`).join('\n')}\n`
    : ''
  const projs = opts.projects.length
    ? `\nPROJEKTY / BUDOWY firmy (nazwa — adres / inwestor). Wybierz projekt TYLKO, gdy dokument na to wskazuje (adres dostawy, nazwa budowy, opis od użytkownika); inaczej null:\n${opts.projects
        .map(p => `- ${p.name}${p.hint ? ` — ${p.hint}` : ''}`)
        .join('\n')}\n`
    : ''
  const hint = opts.hint ? `\nUżytkownik dopisał do dokumentu: "${opts.hint.slice(0, 500)}"\n` : ''
  return `Przeczytaj załączony dokument zakupu (faktura, faktura uproszczona albo paragon – zdjęcie lub PDF). Dokument może być po ukraińsku, polsku, niemiecku, angielsku albo w innym języku (рахунок, видаткова накладна, фіскальний чек, Rechnung, Invoice): odczytaj go w oryginale, a "summary" i "note" pisz po ukraińsku. Kupującym (NABYWCĄ) jest nasza firma: "${opts.company.name}"${opts.company.nip ? `, код ЄДРПОУ/РНОКПП ${opts.company.nip}` : ''}. Sprzedawca to druga strona.
${hint}${cats}${projs}
Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{
 "is_purchase": czy to dokument zakupu przez naszą firmę (true/false),
 "doc_kind": "invoice" (faktura VAT), "simplified" (paragon z kodem nabywcy), "receipt" (фіскальний чек bez kodu nabywcy),
 "number": numer faktury / paragonu dokładnie jak na dokumencie albo null,
 "wz": lista numerów dokumentów wydania (видаткова накладна, ТТН, WZ, dokument dostawy, Lieferschein, dodací list, delivery note), na podstawie których wystawiono fakturę – dokładnie jak na dokumencie; brak = [],
 "issue_date": data wystawienia "YYYY-MM-DD",
 "sale_date": data sprzedaży "YYYY-MM-DD" albo null,
 "due_date": termin płatności "YYYY-MM-DD" albo null,
 "seller_name": pełna nazwa sprzedawcy,
 "seller_nip": ukraiński kod sprzedawcy: код ЄДРПОУ (8 cyfr) albo РНОКПП (10 cyfr), a gdy go nie ma ІПН (12 cyfr); tylko cyfry albo null – dla sprzedawcy z zagranicy null,
 "seller_address": adres sprzedawcy w jednej linii albo null,
 "seller_country": kod kraju sprzedawcy (2 litery: "UA", "PL", "DE", "CZ", "GB", "US"…) albo null,
 "seller_vat_id": numer VAT sprzedawcy z zagranicy z prefiksem kraju, np. "DE123456789", "CZ12345678" (USt-IdNr., DIČ, VAT No.) albo null,
 "reverse_charge": true, gdy na fakturze jest odwrotne obciążenie bez VAT sprzedawcy ("reverse charge", "Steuerschuldnerschaft des Leistungsempfängers", "přenesení daňové povinnosti", "VAT 0% – art. 196") – inaczej false,
 "buyer_name": nazwa nabywcy z dokumentu albo null,
 "buyer_nip": kod nabywcy (ЄДРПОУ / РНОКПП, tylko cyfry) albo null,
 "payment_method": "cash" (gotówka), "card" (karta, terminal), "mobile" (BLIK, płatność telefonem), "transfer" (przelew), "other" albo null,
 "paid": czy zapłacono przy zakupie (paragon, "zapłacono", wydruk terminala, do zapłaty 0) – true/false/null,
 "paid_date": data zapłaty "YYYY-MM-DD" albo null,
 "prices": "net", gdy ceny w pozycjach są netto, "gross", gdy brutto (paragony zawsze brutto),
 "items": [{ "name": nazwa towaru/usługi (pełna, bez skrótów kasowych, jeśli da się je rozwinąć; w języku dokumentu), "unit": jednostka ("szt.", "kg", "m2", "usł."…), "quantity": ilość, "unit_price": cena jednostkowa (netto albo brutto – zgodnie z "prices"), "vat_rate": stawka VAT z dokumentu jako liczba (ukraińskie 20, 14, 7, 0; zagraniczne np. 19, 21, 23) albo "zw" (без ПДВ, звільнено); przy odwrotnym obciążeniu "np"; na paragonie weź procent podany przy literze (np. "ПДВ А 20%"), "value": wartość pozycji (netto albo brutto – zgodnie z "prices") }],
 "net_total": razem netto albo null,
 "vat_total": razem VAT albo null,
 "gross_total": razem do zapłaty brutto,
 "currency": kod waluty dokumentu ("UAH", "EUR", "CZK", "USD", "GBP"…; "€" = "EUR", "Kč" = "CZK", "$" = "USD", "zł" = "PLN", "грн" = "UAH", "₴" = "UAH"),
 "summary": opis zakupu po ukraińsku w jednym krótkim zdaniu (co kupiono i do czego, np. "Миття службового автомобіля", "Клей і гіпсокартон на об’єкт"),
 "category": nazwa kategorii kosztów z listy albo null,
 "project": nazwa projektu z listy albo null,
 "project_reason": krótko, po czym rozpoznano projekt, albo null,
 "confidence": pewność odczytu numeru, sprzedawcy i kwot od 0 do 1,
 "note": jedno krótkie zdanie po ukraińsku, co jest nieczytelne albo niepewne (albo null)
}
Kwoty jako liczby z kropką ("1 005,29 грн" = 1005.29, "1.234,56 €" = 1234.56, "$1,234.56" = 1234.56). Daty zamień na "YYYY-MM-DD" (niemieckie i czeskie "15.12.2026", amerykańskie "12/15/2026" = miesiąc/dzień/rok – także na fakturach z USA jak Google, Apple, OpenAI, brytyjskie i europejskie "15/12/2026" = dzień/miesiąc/rok, "Dec 15, 2026", "15 déc. 2026", "15. Dezember 2026", "2026年12月15日"). Gdy kwoty są w dwóch walutach, podawaj walutę i kwoty z części "do zapłaty" / "Total" dokumentu. Nie zgaduj — brak danych to null.`
}

export interface PurchaseLine {
  name: string
  unit: string
  quantity: number
  /** Stawka ПДВ: "20", "14", "7", "0", "zw" */
  rate: string
  net: number
  vat: number
  gross: number
  unitNet: number
  unitGross: number
}

export interface PurchaseReading {
  isPurchase: boolean
  kind: 'invoice' | 'simplified' | 'receipt'
  number: string | null
  /** Numery WZ (dokumentów wydania) z faktury */
  wz?: string[]
  issueDate: string | null
  saleDate: string | null
  dueDate: string | null
  sellerName: string | null
  sellerNip: string | null
  sellerAddress: string | null
  /** Kraj sprzedawcy (2 litery), gdy z zagranicy */
  sellerCountry: string | null
  /** Numer VAT sprzedawcy z zagranicy z prefiksem kraju (DE…, CZ…) */
  sellerVatId: string | null
  /** Faktura zagraniczna: polskiego VAT nie odliczamy (VAT obcy jest kosztem), odwrotne obciążenie – rozliczenie WNT / importu usług */
  foreign: boolean
  reverseCharge: boolean
  buyerName: string | null
  buyerNip: string | null
  paymentMethod: 'cash' | 'card' | 'mobile' | 'transfer' | 'other' | null
  paid: boolean
  paidDate: string | null
  lines: PurchaseLine[]
  net: number
  vat: number
  gross: number
  currency: string
  summary: string | null
  category: string | null
  project: string | null
  projectReason: string | null
  confidence: number
  note: string | null
}

const str = (s: string | null | undefined, max = 300) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return v || null
}
export const isoDate = (s: string | null | undefined) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null
const money = (n: number | null | undefined) =>
  typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e10 ? round2(n) : null
const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

/** Stawka VAT z odczytu („5%”, 5, „zw”, litera z paragonu). */
export function rateCode(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '20'
  const t = String(v).toLowerCase().replace('%', '').trim()
  if (/^(z|без|звільн)/.test(t)) return 'zw'
  if (t === 'np' || /^(np|n\.p|rc|reverse|oo)/.test(t)) return 'np'
  // Litery na paragonach РРО każda kasa przypisuje sama; pewna jest tylko А = 20%
  if (t === 'a' || t === 'а') return '20'
  const n = Number(t.replace(',', '.'))
  return [20, 14, 7, 0].includes(n) ? String(n) : '20'
}
export const rateValue = (rate: string) => (/^\d+$/.test(rate) ? Number(rate) / 100 : 0)

/** Pozycja z kwotami netto / VAT / brutto (z ceny netto albo brutto). */
export function makeLine(input: {
  name: string
  unit?: string | null
  quantity?: number | null
  rate: string
  value?: number | null
  unitPrice?: number | null
  prices: 'net' | 'gross'
}): PurchaseLine | null {
  const name = str(input.name, 500)
  if (!name) return null
  const qty = typeof input.quantity === 'number' && input.quantity > 0 ? input.quantity : 1
  const r = rateValue(input.rate)
  let value = money(input.value)
  const price = money(input.unitPrice)
  if (value === null && price !== null) value = round2(price * qty)
  if (value === null || value === 0) return null
  const gross = input.prices === 'gross' ? value : round2(value * (1 + r))
  const net = input.prices === 'net' ? value : round2(value / (1 + r))
  return {
    name,
    unit: str(input.unit, 20) ?? 'szt.',
    quantity: qty,
    rate: input.rate,
    net,
    vat: round2(gross - net),
    gross,
    unitNet: Math.round((net / qty) * 10000) / 10000,
    unitGross: Math.round((gross / qty) * 10000) / 10000,
  }
}

/** Sumy faktury z pozycji (VAT liczony od sumy netto w każdej stawce, jak na fakturze). */
export function totalsOf(lines: PurchaseLine[]) {
  const by = new Map<string, { net: number; gross: number }>()
  for (const l of lines) {
    const g = by.get(l.rate) ?? { net: 0, gross: 0 }
    g.net += l.net
    g.gross += l.gross
    by.set(l.rate, g)
  }
  let net = 0
  let vat = 0
  for (const g of by.values()) {
    net += round2(g.net)
    vat += round2(g.gross) - round2(g.net)
  }
  net = round2(net)
  vat = round2(vat)
  return { net, vat, gross: round2(net + vat) }
}

/** Stawka obcego VAT jako ułamek (19 → 0.19), do przeliczenia netto zagranicznej pozycji na brutto. */
function foreignRate(v: number | string | null | undefined): number {
  const n = Number(
    String(v ?? '')
      .replace('%', '')
      .replace(',', '.')
      .trim(),
  )
  return Number.isFinite(n) && n > 0 && n < 50 ? n / 100 : 0
}

export function toPurchaseReading(
  ai: PurchaseAiRaw,
  opts: { ourNip?: string | null; categories?: string[]; projects?: string[] } = {},
): PurchaseReading {
  const prices = ai.prices === 'net' ? 'net' : 'gross'
  const ours = digits(opts.ourNip)
  let vatId = (ai.seller_vat_id ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  // AI wpisało nasz własny numer VAT (nabywcy) jako numer sprzedawcy – pomijamy
  if (ours && vatId === `PL${ours}`) vatId = ''
  const country =
    ((ai.seller_country ?? '').toUpperCase().match(/^[A-Z]{2}$/)?.[0] ??
      (/^[A-Z]{2}\d/.test(vatId) ? vatId.slice(0, 2) : null)) ||
    null
  const reverseCharge = ai.reverse_charge === true || ai.items.some(it => rateCode(it.vat_rate) === 'np')
  // Faktura z zagranicy: obcy VAT (19%, 21%…) nie jest податковим кредитом – cała kwota brutto to koszt, stawka „np”
  const foreignVatId = /^[A-Z]{2}/.test(vatId) && !vatId.startsWith('UA')
  const currency = (str(ai.currency, 3) ?? 'UAH').toUpperCase()
  const rawSellerCode = digits(ai.seller_nip)
  const hasUaCode = hasTaxIdLength(rawSellerCode) && rawSellerCode !== ours && !foreignVatId
  // Stawki spoza ukraińskich (19%, 21%, 23%…) albo waluta obca bez ukraińskiego kodu sprzedawcy = dokument zagraniczny
  const foreignRates = ai.items.some(it => {
    const n = Number(
      String(it.vat_rate ?? '')
        .replace('%', '')
        .replace(',', '.')
        .trim(),
    )
    return Number.isFinite(n) && n > 0 && ![20, 14, 7].includes(n)
  })
  const foreign =
    (!!country && country !== 'UA') || foreignVatId || (!hasUaCode && (foreignRates || currency !== 'UAH'))
  const lines: PurchaseLine[] = []
  for (const it of ai.items) {
    if (foreign) {
      const r = reverseCharge ? 0 : foreignRate(it.vat_rate)
      const val =
        typeof it.value === 'number'
          ? it.value
          : typeof it.unit_price === 'number'
            ? it.unit_price * (typeof it.quantity === 'number' && it.quantity > 0 ? it.quantity : 1)
            : null
      const l = makeLine({
        name: it.name ?? '',
        unit: it.unit,
        quantity: it.quantity,
        rate: 'np',
        value: val === null ? null : prices === 'net' ? round2(val * (1 + r)) : val,
        prices: 'gross',
      })
      if (l) lines.push(l)
      continue
    }
    const l = makeLine({
      name: it.name ?? '',
      unit: it.unit,
      quantity: it.quantity,
      rate: rateCode(it.vat_rate),
      value: it.value,
      unitPrice: it.unit_price,
      prices,
    })
    if (l) lines.push(l)
  }
  let gross = money(ai.gross_total)
  const sum = totalsOf(lines)
  // Pozycje nie sumują się do kwoty z dokumentu (np. rabat, nieczytelna pozycja): jedna pozycja na całą kwotę
  if (gross !== null && gross > 0 && (!lines.length || Math.abs(sum.gross - gross) > Math.max(0.05, gross * 0.01))) {
    const vatTotal = money(ai.vat_total)
    const rate = foreign
      ? 'np'
      : vatTotal !== null && gross > vatTotal
        ? guessRate(gross, vatTotal)
        : (lines[0]?.rate ?? '20')
    const name = str(ai.summary, 200) ?? (lines.length === 1 ? lines[0].name : 'Закупівля за документом')
    lines.splice(0, lines.length, makeLine({ name, quantity: 1, rate, value: gross, prices: 'gross' })!)
  }
  const t = totalsOf(lines)
  if (gross === null) gross = t.gross
  const sellerNip = digits(ai.seller_nip)
  const buyerNip = digits(ai.buyer_nip)
  const pick = (v: string | null | undefined, list?: string[]) => {
    const s = str(v, 200)
    if (!s || !list?.length) return null
    return list.find(x => x.toLowerCase() === s.toLowerCase()) ?? null
  }
  let kind = ai.doc_kind
  // Paragon z naszym NIP-em to faktura uproszczona (do 450 zł) – VAT do odliczenia
  if (kind === 'receipt' && ours && buyerNip === ours) kind = 'simplified'
  return {
    isPurchase: ai.is_purchase !== false,
    kind,
    number: str(ai.number, 60),
    wz: (ai.wz ?? [])
      .map(w => str(w, 60))
      .filter((w): w is string => !!w)
      .slice(0, 50),
    issueDate: isoDate(ai.issue_date),
    saleDate: isoDate(ai.sale_date),
    dueDate: isoDate(ai.due_date),
    sellerName: str(ai.seller_name),
    sellerNip: !foreign && hasTaxIdLength(sellerNip) && sellerNip !== ours ? sellerNip : null,
    sellerAddress: str(ai.seller_address),
    sellerCountry: country,
    sellerVatId: foreign && vatId ? vatId.slice(0, 20) : null,
    foreign,
    reverseCharge: foreign && reverseCharge,
    buyerName: str(ai.buyer_name),
    buyerNip: hasTaxIdLength(buyerNip) ? buyerNip : null,
    paymentMethod: ai.payment_method ?? null,
    paid:
      ai.paid === true ||
      (ai.paid !== false &&
        (kind !== 'invoice' ||
          ai.payment_method === 'cash' ||
          ai.payment_method === 'card' ||
          ai.payment_method === 'mobile')),
    paidDate: isoDate(ai.paid_date),
    lines,
    net: t.net,
    vat: t.vat,
    gross: t.gross,
    currency,
    summary: str(ai.summary, 300),
    category: pick(ai.category, opts.categories),
    project: pick(ai.project, opts.projects),
    projectReason: str(ai.project_reason, 200),
    confidence: ai.confidence,
    note: foreign
      ? [
          str(ai.note),
          reverseCharge
            ? 'Іноземний рахунок без ПДВ продавця: перевірте з бухгалтером, чи нарахувати ПДВ на послуги нерезидента (ст. 208 ПКУ).'
            : 'Іноземний рахунок: ПДВ іншої країни є витратою, до податкового кредиту він не входить.',
        ]
          .filter(Boolean)
          .join(' ')
      : str(ai.note),
  }
}

/** Stawka z proporcji VAT do brutto (23 / 8 / 5 / 0). */
export function guessRate(gross: number, vat: number): string {
  const net = gross - vat
  if (net <= 0) return '20'
  const r = vat / net
  for (const [code, v] of [
    ['20', 0.2],
    ['14', 0.14],
    ['7', 0.07],
  ] as const)
    if (Math.abs(r - v) < 0.01) return code
  return vat === 0 ? '0' : '20'
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const el = (name: string, v: string | number | null | undefined) =>
  v === null || v === undefined || v === '' ? '' : `<${name}>${esc(String(v))}</${name}>`
const amt = (n: number) => round2(n).toFixed(2)

const P13: Record<string, [string, string | null]> = {
  '20': ['P_13_1', 'P_14_1'],
  '14': ['P_13_2', 'P_14_2'],
  '7': ['P_13_3', 'P_14_3'],
  '0': ['P_13_6_1', null],
  zw: ['P_13_7', null],
  np: ['P_13_8', null],
}

const PAY_CODE: Record<string, string> = { cash: '1', card: '2', transfer: '6', mobile: '7' }

export const PHOTO_KSEF_PREFIX = 'ZDJ-'
export const photoKsefNumber = (documentId: string) => `${PHOTO_KSEF_PREFIX}${documentId}`
export const isPhotoKsefNumber = (n: string | null | undefined) => !!n && n.startsWith(PHOTO_KSEF_PREFIX)

/**
 * XML w strukturze FA z odczytu zdjęcia. To nie jest e-faktura z KSeF — tylko zapis pozycji, kwot i płatności
 * w formacie, który czyta reszta aplikacji (podgląd, podział na pozycje, materiały, magazyn, zapłata gotówką / kartą).
 */
export function buildPurchaseXml(r: PurchaseReading, buyer: { name: string; nip: string | null }): string {
  const groups = new Map<string, { net: number; gross: number }>()
  for (const l of r.lines) {
    const g = groups.get(l.rate) ?? { net: 0, gross: 0 }
    g.net += l.net
    g.gross += l.gross
    groups.set(l.rate, g)
  }
  const p13 = [...groups.entries()]
    .map(([rate, g]) => {
      const [n, v] =
        P13[rate] ?? (/^np/.test(rate) ? P13.np : rateValue(rate) ? P13['20'] : /^0/.test(rate) ? P13['0'] : P13.zw)
      return el(n, amt(g.net)) + (v ? el(v, amt(round2(g.gross) - round2(g.net))) : '')
    })
    .join('')
  const pay =
    r.paid || r.paymentMethod || r.dueDate
      ? `<Platnosc>${r.paid ? el('Zaplacono', 1) + el('DataZaplaty', r.paidDate ?? r.issueDate) : ''}${
          !r.paid && r.dueDate ? `<TerminPlatnosci>${el('Termin', r.dueDate)}</TerminPlatnosci>` : ''
        }${r.paymentMethod && PAY_CODE[r.paymentMethod] ? el('FormaPlatnosci', PAY_CODE[r.paymentMethod]) : r.paymentMethod ? el('OpisPlatnosci', 'inna') : ''}</Platnosc>`
      : ''
  const lines = r.lines
    .map(
      (l, i) =>
        `<FaWiersz>${el('NrWierszaFa', i + 1)}${el('P_7', l.name)}${el('P_8A', l.unit)}${el('P_8B', l.quantity)}${el('P_9A', l.unitNet)}${el('P_9B', l.unitGross)}${el('P_11', amt(l.net))}${el('P_11A', amt(l.gross))}${el('P_12', l.rate)}</FaWiersz>`,
    )
    .join('')
  const kind = r.kind === 'invoice' ? 'VAT' : 'UPR'
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/">` +
    `<Naglowek><KodFormularza>FA</KodFormularza><SystemInfo>Super Księgowa – odczyt zdjęcia</SystemInfo></Naglowek>` +
    `<Podmiot1><DaneIdentyfikacyjne>${el('NIP', r.sellerNip)}${
      r.sellerVatId && /^[A-Z]{2}/.test(r.sellerVatId)
        ? el('KodUE', r.sellerVatId.slice(0, 2)) + el('NrVatUE', r.sellerVatId.slice(2))
        : ''
    }${el('Nazwa', r.sellerName ?? 'Продавець')}</DaneIdentyfikacyjne>${
      r.sellerAddress
        ? `<Adres><KodKraju>${r.sellerCountry ?? 'UA'}</KodKraju>${el('AdresL1', r.sellerAddress)}</Adres>`
        : ''
    }</Podmiot1>` +
    `<Podmiot2><DaneIdentyfikacyjne>${el('NIP', r.buyerNip ?? buyer.nip)}${el('Nazwa', r.buyerName ?? buyer.name)}</DaneIdentyfikacyjne></Podmiot2>` +
    `<Fa>${el('KodWaluty', r.currency)}${el('P_1', r.issueDate)}${el('P_2', r.number ?? 'bez numeru')}${el('P_6', r.saleDate)}${p13}${el('P_15', amt(r.gross))}${
      // Odwrotne obciążenie z odczytu: VAT nalicza nabywca – w ewidencji JPK samonaliczenie
      r.reverseCharge ? '<Adnotacje><P_18>1</P_18></Adnotacje>' : ''
    }${el('RodzajFaktury', kind)}${lines}${pay}${
      r.summary ? `<DodatkowyOpis>${el('Klucz', 'Opis')}${el('Wartosc', r.summary)}</DodatkowyOpis>` : ''
    }${(r.wz ?? []).map(w => el('WZ', w)).join('')}</Fa></Faktura>`
  )
}

/** Nabywca z dokumentu; dane firmy uzupełniamy tylko tam, gdzie dokument go nie podaje. */
export function purchaseBuyer(
  r: Pick<PurchaseReading, 'kind' | 'foreign' | 'buyerName' | 'buyerNip'>,
  company: { name: string | null; nip: string | null },
): { name: string | null; nip: string | null } {
  if (r.kind !== 'invoice' || r.foreign || (!r.buyerNip && !r.buyerName))
    return { name: r.buyerName ?? company.name, nip: r.buyerNip ?? company.nip }
  return { name: r.buyerName ?? company.name, nip: r.buyerNip }
}

/**
 * Księgowanie: paragon bez NIP-u firmy to koszt bez odliczenia VAT.
 * waitsForInvoice = paragon z NIP od 2027 r. (receiptNeedsKsefInvoice): VAT dopiero po decyzji księgowej.
 */
export function bookingFor(
  kind: PurchaseReading['kind'],
  waitsForInvoice = false,
): {
  kpir_category: string | null
  vat_deduction: string | null
} {
  return kind === 'receipt' || waitsForInvoice
    ? { kpir_category: 'no_vat_deduction', vat_deduction: '0' }
    : { kpir_category: null, vat_deduction: null }
}

export const KIND_LABEL: Record<PurchaseReading['kind'], string> = {
  invoice: 'Рахунок із фото',
  simplified: 'Чек із кодом покупця',
  receipt: 'Чек',
}

/** Edycja pozycji ze zdjęcia przez użytkownika (kwoty brutto albo netto, stawka). */
export const EditLine = z.object({
  name: z.string().trim().min(1).max(500),
  unit: z.string().trim().max(20).nullish(),
  quantity: num.refine(n => n > 0).catch(1),
  rate: z.string().transform(v => rateCode(v)),
  value: num,
  prices: z.enum(['net', 'gross']).catch('gross'),
})
export type EditLineInput = z.infer<typeof EditLine>

/** Pozycje z XML (podgląd) → wiersze do edycji. */
export function readingFromEdit(base: PurchaseReading, lines: EditLineInput[]): PurchaseReading {
  const out = lines
    .map(l =>
      makeLine({ name: l.name, unit: l.unit, quantity: l.quantity, rate: l.rate, value: l.value, prices: l.prices }),
    )
    .filter((l): l is PurchaseLine => !!l)
  const t = totalsOf(out)
  return { ...base, lines: out, net: t.net, vat: t.vat, gross: t.gross }
}

import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'
import { APP_LOCALE } from '@/lib/country'
import { z } from 'zod'
import { round2 } from '@/lib/utils'

/**
 * Faktura sprzedaży ze zdjęcia / PDF (wystawiona poza aplikacją, np. ręcznie albo w innym programie) – część bez serwera.
 * Odczyt AI → dane szkicu z ORYGINALNYM numerem i datami. Szkic nie jest wystawiany ani wysyłany do KSeF bez potwierdzenia.
 */

const num = z.preprocess(
  v => (typeof v === 'string' ? Number(v.replace(/\s/g, '').replace(',', '.')) : v),
  z.number().finite(),
)

export const PhotoAi = z.object({
  is_invoice: z.boolean().catch(false),
  is_correction: z.boolean().nullish().catch(null),
  corrected_number: z.string().nullish().catch(null),
  corrected_issue_date: z.string().nullish().catch(null),
  correction_reason: z.string().nullish().catch(null),
  number: z.string().nullish().catch(null),
  issue_date: z.string().nullish().catch(null),
  sale_date: z.string().nullish().catch(null),
  due_date: z.string().nullish().catch(null),
  buyer_name: z.string().nullish().catch(null),
  buyer_nip: z.string().nullish().catch(null),
  buyer_address: z.string().nullish().catch(null),
  payment_method: z.enum(['cash', 'card', 'transfer', 'other']).nullish().catch(null),
  paid: z.boolean().nullish().catch(null),
  prices: z.enum(['net', 'gross']).catch('net'),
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
  gross_total: num.nullish().catch(null),
  net_total: num.nullish().catch(null),
  vat_total: num.nullish().catch(null),
  currency: z.string().nullish().catch(null),
  exemption_basis: z.string().nullish().catch(null),
  confidence: num.catch(0),
  note: z.string().nullish().catch(null),
})
export type PhotoAiRaw = z.infer<typeof PhotoAi>

export const photoPrompt = (company: {
  name: string
  nip: string | null
}) => `Przeczytaj załączoną fakturę (zdjęcie albo PDF). Wystawiła ją nasza firma (SPRZEDAWCA): "${company.name}"${company.nip ? `, NIP ${company.nip}` : ''}. Nabywca to druga strona – nie myl go z naszą firmą.

Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{
 "is_invoice": czy to faktura (true/false),
 "number": numer faktury dokładnie jak na dokumencie (np. "513/2026"),
 "issue_date": data wystawienia "YYYY-MM-DD",
 "sale_date": data sprzedaży / dostawy "YYYY-MM-DD" albo null,
 "due_date": termin płatności "YYYY-MM-DD" albo null,
 "buyer_name": pełna nazwa nabywcy,
 "buyer_nip": NIP nabywcy (tylko cyfry) albo null,
 "buyer_address": adres nabywcy w jednej linii albo null,
 "payment_method": "cash" (gotówka), "card" (karta), "transfer" (przelew), "other" albo null,
 "paid": czy na fakturze zaznaczono zapłatę (np. "zapłacono", "zapłacono gotówką", do zapłaty 0) – true/false/null,
 "prices": "net", gdy ceny jednostkowe w pozycjach są netto, "gross", gdy brutto,
 "items": [{ "name": nazwa towaru/usługi, "unit": jednostka ("szt.", "kg", "kpl"…), "quantity": ilość, "unit_price": cena jednostkowa (netto albo brutto – zgodnie z "prices"), "vat_rate": stawka VAT (23, 8, 5, 0 albo "zw"), "value": wartość pozycji (netto albo brutto – zgodnie z "prices") }],
 "gross_total": razem do zapłaty brutto (przy korekcie: różnica brutto „do zapłaty / do zwrotu”, ujemna przy zmniejszeniu),
 "net_total": razem netto (przy korekcie: różnica netto, ujemna przy zmniejszeniu) albo null,
 "vat_total": razem VAT (przy korekcie: różnica VAT) albo null,
 "is_correction": czy to faktura KORYGUJĄCA (np. „Розрахунок коригування”, „Коригування”, „Коригуюча накладна/рахунок”, „Faktura korygująca”, kolumny „до коригування / після коригування”) – true/false,
 "corrected_number": przy korekcie numer faktury korygowanej (pierwotnej), dokładnie jak na dokumencie, albo null,
 "corrected_issue_date": przy korekcie data wystawienia faktury korygowanej "YYYY-MM-DD" albo null,
 "correction_reason": przy korekcie przyczyna korekty (krótko) albo null,
 "currency": waluta ("UAH"),
 "confidence": pewność odczytu numeru, nabywcy i kwot od 0 do 1,
 "note": jedno krótkie zdanie po ukraińsku, co jest nieczytelne albo niepewne (albo null)
}
Kwoty jako liczby z kropką ("1 005,29 грн" = 1005.29). Pismo odręczne czytaj starannie. Nie zgaduj — brak danych to null.`

export interface PhotoItem {
  name: string
  unit: string
  quantity: number
  unit_price: number
  vat_rate: string
}

export interface PhotoInvoice {
  number: string | null
  issueDate: string | null
  saleDate: string | null
  dueDate: string | null
  buyerName: string | null
  buyerNip: string | null
  buyerAddress: string | null
  paymentMethod: 'cash' | 'card' | 'transfer' | 'other' | null
  paid: boolean
  calcFrom: 'net' | 'gross'
  items: PhotoItem[]
  grossTotal: number | null
  currency: string
  confidence: number
  note: string | null
  /** Faktura korygująca (z innego programu) – nie robimy z niej szkicu zwykłej faktury */
  isCorrection: boolean
  correctedNumber: string | null
  correctedIssueDate: string | null
  correctionReason: string | null
  netTotal: number | null
  vatTotal: number | null
  /** Podstawa zwolnienia z VAT (stawka „zw”), np. „art. 113 ust. 1 i 9 ustawy o VAT” */
  exemptionBasis?: string | null
}

const str = (s: string | null | undefined, max = 300) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return v || null
}
const isoDate = (s: string | null | undefined) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null
const money = (n: number | null | undefined) =>
  typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e10 ? round2(n) : null

/** Kod stawki VAT aplikacji z odczytu („5%”, 5, „zw”). */
export function vatCode(v: number | string | null | undefined): string | null {
  if (v === null || v === undefined) return null
  const t = String(v).toLowerCase().replace('%', '').trim()
  if (/^(z|звільн)/.test(t)) return 'zw'
  if (/^без/.test(t)) return 'bez'
  const n = Number(t.replace(',', '.'))
  if (n === 0) return '0'
  return [20, 14, 7].includes(n) ? String(n) : null
}

export function toPhotoInvoice(ai: PhotoAiRaw, ourNip?: string | null): PhotoInvoice {
  const items: PhotoItem[] = []
  for (const it of ai.items) {
    const name = str(it.name, 500)
    if (!name) continue
    const qty = typeof it.quantity === 'number' && it.quantity > 0 ? it.quantity : null
    const price = money(it.unit_price)
    const value = money(it.value)
    let quantity = qty ?? 1
    let unitPrice = price ?? (value !== null ? round2(value / quantity) : null)
    if (unitPrice === null || unitPrice === 0) continue
    // Cena nie zgadza się z wartością pozycji (np. ilość 12,2 kg) – zostaje cena z dokumentu, chyba że brak ilości
    if (value !== null && qty === null && Math.abs(round2(quantity * unitPrice) - value) >= 0.02) {
      quantity = 1
      unitPrice = value
    }
    items.push({
      name,
      unit: str(it.unit, 20) ?? 'szt.',
      quantity,
      unit_price: unitPrice,
      vat_rate: vatCode(it.vat_rate) ?? DEFAULT_VAT,
    })
  }
  const nip = (ai.buyer_nip ?? '').replace(/\D/g, '')
  const ours = (ourNip ?? '').replace(/\D/g, '')
  return {
    number: str(ai.number, 60),
    issueDate: isoDate(ai.issue_date),
    saleDate: isoDate(ai.sale_date),
    dueDate: isoDate(ai.due_date),
    buyerName: str(ai.buyer_name),
    buyerNip: hasTaxIdLength(nip) && nip !== ours ? nip : null,
    buyerAddress: str(ai.buyer_address),
    paymentMethod: ai.payment_method ?? null,
    // Gotówka na fakturze wystawionej na miejscu = zapłacona tego dnia (tak pracują firmy z dostawą i gotówką)
    paid: ai.paid === true || (ai.paid !== false && ai.payment_method === 'cash'),
    calcFrom: ai.prices === 'gross' ? 'gross' : 'net',
    items,
    grossTotal: money(ai.gross_total),
    currency: (str(ai.currency, 3) ?? 'UAH').toUpperCase(),
    confidence: ai.confidence,
    note: str(ai.note),
    isCorrection: ai.is_correction === true || !!str(ai.corrected_number),
    correctedNumber: str(ai.corrected_number, 60),
    correctedIssueDate: isoDate(ai.corrected_issue_date),
    correctionReason: str(ai.correction_reason, 300),
    netTotal: money(ai.net_total),
    vatTotal: money(ai.vat_total),
    exemptionBasis: items.some(i => i.vat_rate === 'zw') ? exemptionBasisOf(ai.exemption_basis) : null,
  }
}

/** Podstawa zwolnienia z odczytu: bez „Czynność zwolniona … na podst.”, najwyżej 256 znaków (limit KSeF P_19A). */
export function exemptionBasisOf(raw: string | null | undefined): string | null {
  let v = str(raw, 400)
  if (!v) return null
  v = v.replace(/^.*?\bna\s+podst(?:\.|awie)\s*/i, '').replace(/[.\s]+$/, '')
  if (!/\d|art|§|dyrektyw/i.test(v)) return null
  if (/^art/i.test(v) && /ustawy$/i.test(v)) v = `${v} o VAT`
  return v.slice(0, 256) || null
}

/** Podstawa zwolnienia z dowolnego zdania (np. uwagi AI „…na podst. art. 113 ust. 1 i 9, więc…”); bez artykułu – null. */
export function basisFromText(t: string | null | undefined): string | null {
  const m = (t ?? '').match(/art\.?\s*\d+[a-z]?(?:\s*(?:ust|pkt)\.?\s*\d+[a-z]?(?:\s*(?:i|oraz|,)\s*\d+[a-z]?)*)*/i)
  return m ? exemptionBasisOf(`${m[0].replace(/\s+/g, ' ').trim()} ustawy`) : null
}

/** Ostrzeżenia do szkicu: brak numeru / NIP-u, różnica sumy z odczytem. */
export function photoWarnings(p: PhotoInvoice, builtGross: number | null): string[] {
  const w: string[] = []
  if (!p.number)
    w.push(
      'Nie odczytałem numeru faktury – po wystawieniu dostanie kolejny numer z aplikacji. Wpisz oryginalny numer w szkicu.',
    )
  if (!p.buyerNip) w.push('Brak NIP-u nabywcy – sprawdź w szkicu.')
  if (p.grossTotal !== null && builtGross !== null && Math.abs(p.grossTotal - builtGross) >= 0.01)
    w.push(
      `Suma z pozycji (${builtGross.toFixed(2).replace('.', ',')} грн) różni się od kwoty na zdjęciu (${p.grossTotal.toFixed(2).replace('.', ',')} грн) – sprawdź pozycje.`,
    )
  if (p.items.some(i => i.vat_rate === 'zw') && !p.exemptionBasis)
    w.push(
      'Stawka „zw”, ale nie odczytałem podstawy zwolnienia z VAT – przy zatwierdzeniu weźmiemy ją z poprzedniej faktury firmy; jeśli to inna podstawa, wpisz ją w „Edytuj”.',
    )
  if (p.confidence < 0.7 || p.note) w.push(p.note ?? 'Odczyt zdjęcia jest niepewny – sprawdź pozycje i kwoty.')
  return w
}

const PAY_LABEL: Record<string, string> = { cash: 'gotówka', card: 'karta', transfer: 'przelew', other: 'inna' }

export interface PhotoDraftLine {
  number: string | null
  buyerName: string | null
  buyerNip: string | null
  /** Nazwa nabywcy wzięta z rejestru po NIP-ie (inna niż odczytana ze zdjęcia) */
  buyerFromRegistry?: boolean
  gross: number
  currency: string
  issueDate: string | null
  paymentMethod: string | null
  paid: boolean
  warnings: string[]
  link: string
}

const plMoney = (n: number, currency = 'UAH') =>
  `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency === 'UAH' ? 'грн' : currency}`
const plDate = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '—')

/** Krótkie podsumowanie jednego szkicu ze zdjęcia (WhatsApp). */
export function formatPhotoDraft(d: PhotoDraftLine): string {
  const pay = d.paymentMethod
    ? `${PAY_LABEL[d.paymentMethod] ?? d.paymentMethod}${d.paid ? ', zapłacona' : ''}`
    : d.paid
      ? 'zapłacona'
      : null
  return [
    `🧾 *Faktura ${d.number ?? '(bez numeru)'}* ze zdjęcia – nie ma jej w KSeF ani w Fakturach`,
    `Nabywca: ${d.buyerName ?? '❓ nieznany'}${d.buyerNip ? `, NIP ${d.buyerNip}` : ''}${d.buyerFromRegistry ? ' (nazwa z rejestru po NIP)' : ''}`,
    `*Brutto ${plMoney(d.gross, d.currency)}* · wystawiona ${plDate(d.issueDate)}${pay ? ` · ${pay}` : ''}`,
    ...d.warnings.map(w => `⚠️ ${w}`),
    `Szkic: ${d.link}`,
  ].join('\n')
}

/** Pytanie o zapis i KSeF – dotyczy wszystkich faktur ze zdjęć wysłanych w tej paczce. */
export const PHOTO_DRAFT_QUESTION = [
  'Zapisać w Fakturach sprzedaży? Odpisz:',
  '*TAK* – zapiszę i wyślę do KSeF',
  '*TAK BEZ KSEF* – zapiszę bez wysyłania (np. faktura wystawiona ręcznie, w KSeF jej nie ma)',
  '*NIE* – usunę szkice (zdjęcia zostaną w „Moje dokumenty”)',
  'Odpowiedź dotyczy wszystkich faktur ze zdjęć wysłanych teraz.',
].join('\n')

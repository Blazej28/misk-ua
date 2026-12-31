import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { z } from 'zod'
import { recordAiTokens } from '@/lib/billing/usage'
import { cleanNip } from './validators'
import { round2 } from '@/lib/utils'
import { AI_MODELS } from '@/lib/ai/models'
import { limitPdfPages, pagesPrompt, withPagesNote, type PagesRead } from '@/lib/pdf/limit-pages'

/**
 * Odczyt protokołu odbioru robót (lub zestawienia prac do zafakturowania) przez AI:
 * kto jest nabywcą (zleceniodawca), jakie prace, ilości i kwoty, okres, umowa i budowa.
 * Na tej podstawie powstaje szkic faktury sprzedaży — wystawiany dopiero po potwierdzeniu.
 */

const MODELS = [process.env.PROTOCOL_AI_MODEL, AI_MODELS.smart, process.env.DOCUMENT_AI_MODEL, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)
const MAX_BYTES = 20 * 1024 * 1024
const MAX_PDF_PAGES = 10
export const PROTOCOL_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

const num = z.preprocess(
  v => (typeof v === 'string' ? Number(v.replace(/\s/g, '').replace(',', '.')) : v),
  z.number().finite(),
)

const Ai = z.object({
  is_protocol: z.boolean().catch(false),
  is_invoice: z.boolean().nullish().catch(null),
  buyer_name: z.string().nullish().catch(null),
  buyer_nip: z.string().nullish().catch(null),
  buyer_address: z.string().nullish().catch(null),
  contract_number: z.string().nullish().catch(null),
  site: z.string().nullish().catch(null),
  site_address: z.string().nullish().catch(null),
  protocol_date: z.string().nullish().catch(null),
  period_from: z.string().nullish().catch(null),
  period_to: z.string().nullish().catch(null),
  items: z
    .array(
      z.object({
        name: z.string().catch(''),
        unit: z.string().nullish().catch(null),
        quantity: num.nullish().catch(null),
        unit_price: num.nullish().catch(null),
        net: num.nullish().catch(null),
      }),
    )
    .catch([]),
  net_total: num.nullish().catch(null),
  vat_rate: num.nullish().catch(null),
  confidence: z.number().min(0).max(1).catch(0),
  note: z.string().nullish().catch(null),
  protocol_number: z.string().nullish().catch(null),
  client_representative: z.string().nullish().catch(null),
  contractor_representative: z.string().nullish().catch(null),
  remarks: z.string().nullish().catch(null),
})
type AiRaw = z.infer<typeof Ai>

export interface ProtocolItem {
  name: string
  unit: string
  quantity: number
  unit_price: number
  net: number
}

export interface ProtocolReading {
  is_protocol: boolean
  /** Plik to już wystawiona faktura (tytuł „Faktura”, numer faktury), a nie protokół do zafakturowania */
  is_invoice?: boolean
  buyer_name: string | null
  buyer_nip: string | null
  buyer_address: string | null
  contract_number: string | null
  site: string | null
  site_address: string | null
  protocol_date: string | null
  period_from: string | null
  period_to: string | null
  items: ProtocolItem[]
  net_total: number | null
  vat_rate: number | null
  confidence: number
  note: string | null
  /** Numer protokołu dokładnie jak w dokumencie od zleceniodawcy (np. „5/2026”) */
  protocol_number?: string | null
  /** Przedstawiciele stron wpisani w dokumencie */
  client_representative?: string | null
  contractor_representative?: string | null
  /** Uwagi wpisane w samym protokole (nie nasze notatki) */
  remarks?: string | null
}

export const prompt = (company: {
  name: string
  nip: string | null
}) => `Jesteś asystentem polskiego biura rachunkowego firmy budowlanej. Przeczytaj załączony protokół odbioru robót (albo inne zestawienie wykonanych prac do zafakturowania).
Nasza firma (WYKONAWCA, wystawi fakturę): "${company.name}"${company.nip ? `, NIP ${company.nip}` : ''}.
Nabywca faktury to druga strona: zleceniodawca / zamawiający / generalny wykonawca. Nie myl go z naszą firmą.

Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{
 "is_invoice": czy to już WYSTAWIONA FAKTURA (tytuł „Faktura”, „Faktura VAT”, numer faktury, sprzedawca i nabywca), a nie protokół ani zestawienie prac — true/false,
 "is_protocol": czy dokument opisuje wykonane prace do zafakturowania (protokół odbioru, zestawienie robót, kosztorys powykonawczy) — true/false,
 "buyer_name": pełna nazwa zleceniodawcy (nabywcy), jak w dokumencie,
 "buyer_nip": NIP zleceniodawcy, tylko jeśli jest w dokumencie (NIE nasz NIP), inaczej null,
 "buyer_address": adres zleceniodawcy albo null,
 "contract_number": numer umowy / zlecenia albo null,
 "site": nazwa projektu / budowy / obiektu / inwestycji / zadania (np. z pól "Budowa", "Obiekt", "Inwestycja", "Projekt", "Zadanie", "Nazwa zadania") bez słów "budowa" i "projekt" (np. "Central Park"), albo null,
 "site_address": adres budowy / obiektu (ulica, miasto), jeśli jest podany, albo null,
 "protocol_date": data sporządzenia protokołu "YYYY-MM-DD" albo null,
 "period_from", "period_to": okres wykonania prac "YYYY-MM-DD" albo null,
 "items": pozycje do zafakturowania z kolumny wartości robót wykonanych W TYM OKRESIE (nie narastająco, nie z całej umowy):
   [{ "name": nazwa pracy po ukraińsku (popraw tylko oczywiste literówki, nie skracaj), "unit": jednostka (np. "kpl", "m2", "mb", "szt."), "quantity": ilość (liczba, gdy brak: 1), "unit_price": cena jednostkowa netto albo null, "net": wartość netto pozycji }],
 "net_total": łączna wartość netto do zafakturowania w tym okresie (liczba),
 "vat_rate": stawka VAT, tylko jeśli jest podana w dokumencie (np. 8 albo 23), inaczej null,
 "confidence": pewność odczytu kwot i nabywcy od 0 do 1,
 "protocol_number": numer protokołu dokładnie tak, jak jest w dokumencie (np. "5/2026", "PO/12/2026"), bez słów "nr" i "protokół", albo null,
 "client_representative": imię i nazwisko przedstawiciela zleceniodawcy wpisane w protokole albo null,
 "contractor_representative": imię i nazwisko osoby działającej w imieniu wykonawcy wpisane w protokole albo null,
 "remarks": treść pola "Uwagi" z protokołu, dosłownie, albo null,
 "note": jedno krótkie zdanie po ukraińsku: co jest niepewne albo czego brakuje (albo null)
}
Kwoty zapisuj jako liczby z kropką dziesiętną ("42 650,00 грн" = 42650). Pomijaj pozycje z zerową wartością w tym okresie. Nie zgaduj — brak danych to null.`

const str = (s: string | null | undefined, max = 300) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return v || null
}
const isoDate = (s: string | null | undefined) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null
const money = (n: number | null | undefined) =>
  typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e11 ? Math.round(n * 100) / 100 : null

/** Zamienia odpowiedź modelu na dane protokołu (z porządkowaniem pozycji i kwot). */
export function toProtocolReading(ai: AiRaw, ourNip?: string | null): ProtocolReading {
  const items: ProtocolItem[] = []
  for (const it of ai.items) {
    const name = str(it.name, 500)
    if (!name) continue
    const qtyRaw = typeof it.quantity === 'number' && it.quantity > 0 ? it.quantity : null
    const price = money(it.unit_price)
    const net = money(it.net) ?? (qtyRaw && price !== null ? round2(qtyRaw * price) : null)
    if (net === null || net === 0) continue
    // Cena jednostkowa: z dokumentu, gdy zgadza się z wartością; inaczej wartość / ilość (albo 1 × wartość)
    let quantity = qtyRaw ?? 1
    let unitPrice = price !== null && Math.abs(round2(quantity * price) - net) < 0.02 ? price : round2(net / quantity)
    if (Math.abs(round2(quantity * unitPrice) - net) >= 0.01) {
      quantity = 1
      unitPrice = net
    }
    items.push({ name, unit: str(it.unit, 20) ?? 'kpl', quantity, unit_price: unitPrice, net })
  }
  let netTotal = money(ai.net_total)
  const sum = round2(items.reduce((s, i) => s + i.net, 0))
  if (!items.length && netTotal && netTotal > 0) {
    items.push({
      name: str(ai.site) ? `Roboty budowlane – ${str(ai.site)}` : 'Roboty budowlane',
      unit: 'kpl',
      quantity: 1,
      unit_price: netTotal,
      net: netTotal,
    })
  }
  if (items.length && (netTotal === null || netTotal === 0)) netTotal = sum
  const nip = cleanNip(ai.buyer_nip)
  const ours = cleanNip(ourNip)
  const vat = typeof ai.vat_rate === 'number' && [0, 5, 8, 23].includes(ai.vat_rate) ? ai.vat_rate : null
  return {
    is_protocol: ai.is_protocol,
    is_invoice: ai.is_invoice === true,
    buyer_name: str(ai.buyer_name),
    buyer_nip: hasTaxIdLength(nip) && nip !== ours ? nip : null,
    buyer_address: str(ai.buyer_address),
    contract_number: str(ai.contract_number, 100),
    site: str(ai.site, 200),
    site_address: str(ai.site_address, 200),
    protocol_date: isoDate(ai.protocol_date),
    period_from: isoDate(ai.period_from),
    period_to: isoDate(ai.period_to),
    items,
    net_total: netTotal,
    vat_rate: vat,
    confidence: ai.confidence,
    note: str(ai.note, 300),
    protocol_number:
      str(ai.protocol_number, 60)?.replace(/^(protok[oó]ł\s+)?(odbioru\s+)?(rob[oó]t\s+)?nr\.?\s*/i, '') || null,
    client_representative: str(ai.client_representative, 200),
    contractor_representative: str(ai.contractor_representative, 200),
    remarks: str(ai.remarks, 3000),
  }
}

function parse(text: string): AiRaw | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const r = Ai.safeParse(JSON.parse(m[0]))
    return r.success ? r.data : null
  } catch {
    return null
  }
}

/** Czyta protokół. Nigdy nie rzuca: przy błędzie zwraca { error }. */
export async function readProtocol(opts: {
  file: { bytes: Uint8Array; mime: string }
  company: { name: string; nip: string | null }
  companyId?: string | null
  userId?: string | null
}): Promise<ProtocolReading | { error: string }> {
  const { bytes, mime } = opts.file
  const isPdf = mime === 'application/pdf'
  if (!PROTOCOL_FILE_TYPES.includes(mime)) return { error: 'Protokół wyślij jako PDF albo zdjęcie (JPG, PNG)' }
  if (bytes.length > MAX_BYTES) return { error: 'Plik jest za duży (limit 20 MB)' }
  let data: Uint8Array
  let cut: ({ bytes: Uint8Array } & PagesRead) | null = null
  try {
    if (isPdf) cut = await limitPdfPages(bytes, MAX_PDF_PAGES)
    data = cut?.bytes ?? bytes
  } catch {
    return { error: 'Nie udało się otworzyć pliku PDF' }
  }
  for (const model of MODELS) {
    try {
      await assertAiBudget(opts.companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(50_000),
        maxOutputTokens: 2_000,
        messages: [
          {
            role: 'user',
            content: [
              isPdf
                ? { type: 'file', data, mediaType: 'application/pdf' }
                : { type: 'image', image: data, mediaType: mime },
              { type: 'text', text: prompt(opts.company) + pagesPrompt(cut) },
            ],
          },
        ],
      })
      await recordAiTokens({
        companyId: opts.companyId,
        userId: opts.userId,
        source: 'invoices',
        model: String(model),
        usage,
      })
      const ai = parse(text)
      if (ai) {
        const reading = toProtocolReading(ai, opts.company.nip)
        return { ...reading, note: withPagesNote(cut, reading.note) }
      }
    } catch (e) {
      console.error('[protocol-ai]', model, e instanceof Error ? e.message : e)
    }
  }
  return { error: 'Nie udało się odczytać protokołu' }
}

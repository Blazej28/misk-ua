import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { z } from 'zod'
import { recordAiTokens } from '@/lib/billing/usage'
import { cleanNip } from '@/lib/taxes/classify'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Odczyt AI do tankowania: zdjęcie licznika (przebieg) i paragon / faktura za paliwo.
 * Jedno wywołanie może dostać kilka plików naraz (upload w aplikacji) albo jeden (WhatsApp).
 */

const MODEL = process.env.VEHICLE_AI_MODEL || process.env.DOCUMENT_AI_MODEL || AI_MODELS.fast
export const VEHICLE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const VEHICLE_FILE_TYPES = [...VEHICLE_IMAGE_TYPES, 'application/pdf']
const MAX_BYTES = 10 * 1024 * 1024

const Result = z.object({
  contains_odometer: z.boolean().catch(false),
  contains_fuel_document: z.boolean().catch(false),
  document_kind: z.enum(['receipt', 'invoice', 'none']).catch('none'),
  odometer_km: z.number().nullish().catch(null),
  registration: z.string().nullish().catch(null),
  liters: z.number().nullish().catch(null),
  amount: z.number().nullish().catch(null),
  currency: z.string().nullish().catch(null),
  date: z.string().nullish().catch(null),
  station: z.string().nullish().catch(null),
  seller_nip: z.string().nullish().catch(null),
  invoice_number: z.string().nullish().catch(null),
  fuel: z.enum(['diesel', 'petrol', 'lpg', 'other']).nullish().catch(null),
  note: z.string().nullish().catch(null),
})

export interface FuelReading {
  hasOdometer: boolean
  hasDocument: boolean
  documentKind: 'receipt' | 'invoice' | null
  odometer: number | null
  registration: string | null
  liters: number | null
  amount: number | null
  currency: string
  date: string | null
  station: string | null
  sellerNip: string | null
  invoiceNumber: string | null
  note: string | null
}

export const EMPTY_READING: FuelReading = {
  hasOdometer: false,
  hasDocument: false,
  documentKind: null,
  odometer: null,
  registration: null,
  liters: null,
  amount: null,
  currency: 'UAH',
  date: null,
  station: null,
  sellerNip: null,
  invoiceNumber: null,
  note: null,
}

const PROMPT = `Jesteś asystentem floty samochodowej polskiej firmy. Dostajesz zdjęcia związane z tankowaniem auta:
zdjęcie licznika (deski rozdzielczej) i/lub paragon albo fakturę za paliwo.

Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{
 "contains_odometer": true, gdy na którymś zdjęciu widać licznik przebiegu,
 "contains_fuel_document": true, gdy jest paragon / faktura / potwierdzenie zakupu PALIWA (ON, Pb95, LPG, AdBlue też się liczy),
 "document_kind": "receipt" | "invoice" | "none",
 "odometer_km": przebieg całkowity z licznika w km (liczba całkowita; NIE licznik dzienny TRIP, NIE zasięg) albo null,
 "registration": numer rejestracyjny auta, jeśli jest na paragonie/fakturze lub zdjęciu, albo null,
 "liters": ilość zatankowanego paliwa w litrach (suma pozycji paliwowych) albo null,
 "amount": kwota brutto zapłacona za cały dokument albo null,
 "currency": "UAH" | "EUR" ... albo null,
 "date": data zakupu "YYYY-MM-DD" albo null,
 "station": nazwa stacji / sprzedawcy (np. "Orlen, Warszawa ul. Puławska") albo null,
 "seller_nip": NIP sprzedawcy albo null,
 "invoice_number": numer faktury lub paragonu albo null,
 "fuel": "diesel" | "petrol" | "lpg" | "other" albo null,
 "note": jedno krótkie zdanie po ukraińsku, gdy coś jest nieczytelne, inaczej null
}
Nie zgaduj: nieczytelne pole to null. Przebieg czytaj cyfra po cyfrze.`

const isoDate = (s: string | null | undefined) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null
const pos = (n: number | null | undefined, max: number) =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < max ? n : null
const str = (s: string | null | undefined, max = 200) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return v || null
}

export function parseReading(text: string): FuelReading | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  let raw: unknown
  try {
    raw = JSON.parse(m[0])
  } catch {
    return null
  }
  const r = Result.safeParse(raw)
  if (!r.success) return null
  const d = r.data
  const odo = pos(d.odometer_km, 3_000_000)
  const amount = pos(d.amount, 1_000_000)
  const nip = cleanNip(d.seller_nip)
  return {
    hasOdometer: d.contains_odometer && odo !== null,
    hasDocument: d.contains_fuel_document,
    documentKind: d.document_kind === 'none' ? null : d.document_kind,
    odometer: odo !== null ? Math.round(odo) : null,
    registration: str(d.registration, 20),
    liters: pos(d.liters, 2000) !== null ? Math.round(d.liters! * 100) / 100 : null,
    amount: amount !== null ? Math.round(amount * 100) / 100 : null,
    currency: d.currency && /^[A-Z]{3}$/.test(d.currency.toUpperCase()) ? d.currency.toUpperCase() : 'UAH',
    date: isoDate(d.date),
    station: str(d.station),
    sellerNip: hasTaxIdLength(nip) ? nip : null,
    invoiceNumber: str(d.invoice_number, 100),
    note: str(d.note, 300),
  }
}

/** Odczyt jednego lub kilku plików. Nigdy nie rzuca: przy błędzie zwraca pusty odczyt z notatką. */
export async function readFuelFiles(
  files: { bytes: Uint8Array; mime: string }[],
  companyId: string | null,
  userId?: string | null,
): Promise<FuelReading> {
  if (files.length === 0) return { ...EMPTY_READING }
  const usable = files.filter(f => VEHICLE_FILE_TYPES.includes(f.mime) && f.bytes.length <= MAX_BYTES).slice(0, 4)
  if (usable.length === 0)
    return { ...EMPTY_READING, note: 'Nie odczytujemy tego rodzaju pliku — wyślij zdjęcie (JPG/PNG) albo PDF' }
  try {
    await assertAiBudget(companyId)
    const { text, usage } = await generateText({
      model: MODEL,
      abortSignal: AbortSignal.timeout(45_000),
      maxOutputTokens: 800,
      messages: [
        {
          role: 'user',
          content: [
            ...usable.map(f =>
              f.mime === 'application/pdf'
                ? ({ type: 'file', data: f.bytes, mediaType: 'application/pdf' } as const)
                : ({ type: 'image', image: f.bytes, mediaType: f.mime } as const),
            ),
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    })
    await recordAiTokens({ companyId, userId, source: 'vehicles', model: MODEL, usage })
    return parseReading(text) ?? { ...EMPTY_READING, note: 'Nie udało się odczytać zdjęcia' }
  } catch (e) {
    console.error('[vehicles/ai] AI error', e instanceof Error ? e.message : e)
    return { ...EMPTY_READING, note: 'Nie udało się automatycznie odczytać zdjęcia' }
  }
}

/** Łączy odczyt nowego zdjęcia z wcześniejszym (np. licznik i paragon wysłane osobno). */
export function mergeReadings(a: FuelReading, b: FuelReading): FuelReading {
  const pick = <K extends keyof FuelReading>(k: K) =>
    b[k] !== null && b[k] !== undefined && b[k] !== false ? b[k] : a[k]
  return {
    hasOdometer: a.hasOdometer || b.hasOdometer,
    hasDocument: a.hasDocument || b.hasDocument,
    documentKind: pick('documentKind'),
    odometer: pick('odometer'),
    registration: pick('registration'),
    liters: pick('liters'),
    amount: pick('amount'),
    currency: b.hasDocument ? b.currency : a.currency,
    date: pick('date'),
    station: pick('station'),
    sellerNip: pick('sellerNip'),
    invoiceNumber: pick('invoiceNumber'),
    note: b.note ?? a.note,
  }
}

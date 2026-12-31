import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { z } from 'zod'
import { recordAiTokens } from '@/lib/billing/usage'
import { formatRegistration, normalizeRegistration, type FuelType } from './core'
import { VEHICLE_FILE_TYPES } from './ai'
import type { RateClass } from './mileage'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Odczyt AI dowodu rejestracyjnego (zdjęcia obu stron albo PDF) do formularza „Dodaj auto”. Nic nie zapisuje.
 */

const MODEL = process.env.VEHICLE_AI_MODEL || process.env.DOCUMENT_AI_MODEL || AI_MODELS.fast
const MAX_BYTES = 10 * 1024 * 1024

const Result = z.object({
  is_registration_document: z.boolean().catch(false),
  registration: z.string().nullish().catch(null),
  make: z.string().nullish().catch(null),
  model: z.string().nullish().catch(null),
  vin: z.string().nullish().catch(null),
  production_year: z.number().nullish().catch(null),
  fuel: z.string().nullish().catch(null),
  engine_cc: z.number().nullish().catch(null),
  category: z.string().nullish().catch(null),
  inspection_due_date: z.string().nullish().catch(null),
  note: z.string().nullish().catch(null),
})

export interface RegistrationReading {
  registration: string | null
  make: string | null
  model: string | null
  vin: string | null
  production_year: number | null
  fuel_type: FuelType | null
  engine_cc: number | null
  rate_class: RateClass | null
  category: string | null
  inspection_due_date: string | null
  note: string | null
}

const PROMPT = `Dostajesz zdjęcia (lub PDF) polskiego dowodu rejestracyjnego pojazdu, zwykle obie strony.
Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{
 "is_registration_document": true, gdy to dowód rejestracyjny (lub pozwolenie czasowe),
 "registration": numer rejestracyjny (pole A) albo null,
 "make": marka (pole D.1), np. "TOYOTA", albo null,
 "model": model / nazwa handlowa (pole D.3), np. "PROACE", albo null,
 "vin": numer VIN (pole E, 17 znaków) albo null,
 "production_year": rok produkcji (liczba) albo null,
 "fuel": rodzaj paliwa (pole P.3), np. "D", "P", "LPG", "EE", "HYBR", albo null,
 "engine_cc": pojemność silnika w cm3 (pole P.1, liczba) albo null,
 "category": kategoria pojazdu (pole J), np. "M1", "N1", albo null,
 "inspection_due_date": termin następnego badania technicznego z pieczątki "YYYY-MM-DD" (najpóźniejsza data) albo null,
 "note": jedno krótkie zdanie po ukraińsku, gdy coś jest nieczytelne, inaczej null
}
Nie zgaduj: nieczytelne pole to null. VIN i numer rejestracyjny czytaj znak po znaku.`

const str = (s: string | null | undefined, max = 100) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return v || null
}
const isoDate = (s: string | null | undefined) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null

/** Kod paliwa z dowodu (P.3) → rodzaj paliwa w aplikacji. */
export function fuelFromCode(code: string | null | undefined): FuelType | null {
  const c = (code ?? '').toUpperCase()
  if (!c) return null
  if (/HYB|HEV|PHEV/.test(c)) return 'hybrid'
  if (/LPG|GAZ/.test(c)) return 'lpg'
  if (/^EE$|ELEK|ELECTR/.test(c)) return 'electric'
  if (/^D$|^ON$|DIESEL|OLEJ/.test(c)) return 'diesel'
  if (/^P$|^PB|BENZ|PETROL/.test(c)) return 'petrol'
  return 'other'
}

const titleCase = (s: string | null) => (s ? s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, m => m.toUpperCase()) : null)

export function parseRegistrationReading(text: string): RegistrationReading | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  let raw: unknown
  try {
    raw = JSON.parse(m[0])
  } catch {
    return null
  }
  const r = Result.safeParse(raw)
  if (!r.success || !r.data.is_registration_document) return null
  const d = r.data
  const reg = normalizeRegistration(d.registration)
  const vin = (d.vin ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const cc = typeof d.engine_cc === 'number' && d.engine_cc > 0 && d.engine_cc < 20000 ? Math.round(d.engine_cc) : null
  const year =
    typeof d.production_year === 'number' && d.production_year >= 1950 && d.production_year <= 2100
      ? Math.round(d.production_year)
      : null
  const category = str(d.category, 10)?.toUpperCase() ?? null
  return {
    registration: reg.length >= 4 && reg.length <= 10 ? formatRegistration(reg) : null,
    make: titleCase(str(d.make)),
    model: str(d.model),
    vin: vin.length === 17 ? vin : null,
    production_year: year,
    fuel_type: fuelFromCode(d.fuel),
    engine_cc: cc,
    rate_class: category?.startsWith('L') ? 'motorcycle' : cc !== null ? (cc > 900 ? 'car_gt900' : 'car_le900') : null,
    category,
    inspection_due_date: isoDate(d.inspection_due_date),
    note: str(d.note, 300),
  }
}

export async function readRegistrationDocument(
  files: { bytes: Uint8Array; mime: string }[],
  companyId: string | null,
): Promise<{ reading: RegistrationReading | null; error?: string }> {
  const usable = files.filter(f => VEHICLE_FILE_TYPES.includes(f.mime) && f.bytes.length <= MAX_BYTES).slice(0, 4)
  if (usable.length === 0) return { reading: null, error: 'Wyślij zdjęcie (JPG/PNG) albo PDF dowodu, do 10 MB' }
  try {
    await assertAiBudget(companyId)
    const { text, usage } = await generateText({
      model: MODEL,
      abortSignal: AbortSignal.timeout(60_000),
      maxOutputTokens: 600,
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
    await recordAiTokens({ companyId, source: 'vehicles', model: MODEL, usage })
    const reading = parseRegistrationReading(text)
    return reading
      ? { reading }
      : { reading: null, error: 'To nie wygląda na dowód rejestracyjny albo zdjęcie jest nieczytelne' }
  } catch (e) {
    console.error('[vehicles/registration-doc] AI error', e instanceof Error ? e.message : e)
    return { reading: null, error: 'Nie udało się odczytać dowodu' }
  }
}

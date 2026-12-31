import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { z } from 'zod'
import { assertAiBudget } from '@/lib/ai/budget'
import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { isEncryptedPdf, pdfPlainText } from '@/lib/pdf/text'
import { maskPesel } from '@/lib/security/pii'
import { AI_MODELS } from '@/lib/ai/models'
import { limitPdfPages, pagesPrompt, withPagesNote } from '@/lib/pdf/limit-pages'

/**
 * Odczyt umowy leasingu (PDF / zdjęcie) przez AI — wypełnia formularz „Dodaj leasing”:
 * leasingodawca i NIP, numer umowy, rodzaj, przedmiot (auto: marka, model, rejestracja, VIN), daty, raty,
 * opłata wstępna, wykup, wartość przedmiotu. Nie zgaduje: brak danych w umowie = null.
 */

const MODEL = process.env.DOCUMENT_AI_MODEL || AI_MODELS.fast
const MAX_BYTES = 15 * 1024 * 1024
const MAX_PDF_PAGES = 12
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

const num = z.number().nullish().catch(null)
const str = z.string().nullish().catch(null)

export const ContractSchema = z.object({
  is_lease: z.boolean().catch(true),
  lessor_name: str,
  lessor_nip: str,
  contract_number: str,
  lease_type: z.enum(['operating', 'financial']).nullish().catch(null),
  subject_kind: z.enum(['vehicle', 'machine', 'it', 'other']).nullish().catch(null),
  subject_name: str,
  vehicle: z
    .object({
      make: str,
      model: str,
      registration: str,
      vin: str,
      production_year: num,
      fuel: str,
      passenger: z.boolean().nullish().catch(null),
    })
    .nullish()
    .catch(null),
  contract_date: str,
  start_date: str,
  end_date: str,
  installments_count: num,
  installment_net: num,
  initial_payment_net: num,
  buyout_net: num,
  subject_value_net: num,
  currency: str,
  notes: str,
})
export type ContractReading = z.infer<typeof ContractSchema>

const PROMPT = (company: {
  name: string
  nip: string | null
}) => `Jesteś asystentem polskiego biura rachunkowego. Odczytaj załączoną umowę leasingu (albo harmonogram / ofertę leasingową).
Korzystający (klient): "${company.name}"${company.nip ? `, NIP ${company.nip}` : ''}.

Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{
 "is_lease": true gdy to umowa / harmonogram / oferta leasingu, false gdy inny dokument,
 "lessor_name": pełna nazwa leasingodawcy (finansującego), "lessor_nip": NIP leasingodawcy (10 cyfr) albo null,
 "contract_number": numer umowy leasingu,
 "lease_type": "operating" (leasing operacyjny) | "financial" (finansowy, kapitałowy) | null gdy nie wynika z dokumentu,
 "subject_kind": "vehicle" (samochód, pojazd, przyczepa) | "machine" (maszyna, urządzenie, wózek widłowy) | "it" (komputer, drukarka, sprzęt biurowy) | "other",
 "subject_name": krótki opis przedmiotu leasingu (np. "Toyota Proace 2.0 D-4D", "Drukarka Konica Minolta C300i"),
 "vehicle": TYLKO dla pojazdu (inaczej null): { "make", "model", "registration" (nr rejestracyjny albo null), "vin" (17 znaków albo null), "production_year" (liczba), "fuel" ("diesel" | "petrol" | "hybrid" | "plugin" | "electric" | "lpg" | null), "passenger": true gdy samochód osobowy, false gdy ciężarowy / dostawczy N1 }",
 "contract_date": data zawarcia umowy "YYYY-MM-DD",
 "start_date": początek okresu leasingu "YYYY-MM-DD" (gdy brak — data wydania przedmiotu albo zawarcia umowy),
 "end_date": koniec okresu leasingu / termin ostatniej raty "YYYY-MM-DD",
 "installments_count": liczba rat leasingowych (bez opłaty wstępnej),
 "installment_net": typowa rata leasingowa NETTO (liczba; gdy podana tylko brutto z ПДВ 20% — podziel przez 1,2),
 "initial_payment_net": opłata wstępna (czynsz inicjalny) NETTO, liczba albo null,
 "buyout_net": wartość wykupu (wartość końcowa / rezydualna) NETTO, liczba albo null,
 "subject_value_net": wartość przedmiotu leasingu NETTO (cena zakupu), liczba albo null,
 "currency": "UAH" | "EUR" | ...,
 "notes": jedno krótkie zdanie po ukraińsku z ważnymi warunkami (np. oprocentowanie zmienne WIBOR, ubezpieczenie w leasingu) albo null
}
Kwoty jako liczby z kropką dziesiętną. Nie zgaduj — brak danych to null.`

const iso = (s: string | null | undefined) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null
const money = (n: number | null | undefined) =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 1e10 ? Math.round(n * 100) / 100 : null
const clip = (s: string | null | undefined, max: number) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return v || null
}

/** Czyści odpowiedź AI do pól formularza (daty ISO, kwoty, NIP, VIN). */
export function normalizeContract(r: ContractReading): ContractReading {
  const nip = (r.lessor_nip ?? '').replace(/\D/g, '')
  const vin = (r.vehicle?.vin ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const count =
    typeof r.installments_count === 'number' && r.installments_count >= 1 && r.installments_count <= 240
      ? Math.round(r.installments_count)
      : null
  return {
    ...r,
    lessor_name: clip(r.lessor_name, 200),
    lessor_nip: hasTaxIdLength(nip) ? nip : null,
    contract_number: clip(r.contract_number, 100),
    subject_name: clip(r.subject_name, 200),
    vehicle: r.vehicle
      ? {
          ...r.vehicle,
          make: clip(r.vehicle.make, 100),
          model: clip(r.vehicle.model, 100),
          registration: clip(r.vehicle.registration, 15),
          vin: vin.length === 17 ? vin : null,
        }
      : null,
    contract_date: iso(r.contract_date),
    start_date: iso(r.start_date) ?? iso(r.contract_date),
    end_date: iso(r.end_date),
    installments_count: count,
    installment_net: money(r.installment_net),
    initial_payment_net: money(r.initial_payment_net),
    buyout_net: money(r.buyout_net),
    subject_value_net: money(r.subject_value_net),
    currency: r.currency && /^[A-Z]{3}$/i.test(r.currency) ? r.currency.toUpperCase() : null,
    notes: clip(r.notes, 500),
  }
}

export function parseContractJson(text: string): ContractReading | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const r = ContractSchema.safeParse(JSON.parse(m[0]))
    return r.success ? normalizeContract(r.data) : null
  } catch {
    return null
  }
}

export async function readLeaseContract(opts: {
  file: { bytes: Uint8Array; mime: string }
  company: { id: string; name: string; nip: string | null }
  userId?: string | null
}): Promise<{ reading: ContractReading | null; error?: string }> {
  const { bytes, mime } = opts.file
  const isPdf = mime === 'application/pdf'
  if (!isPdf && !IMAGE_TYPES.includes(mime))
    return { reading: null, error: 'Odczytam PDF albo zdjęcie (JPG, PNG, WEBP)' }
  if (bytes.length > MAX_BYTES) return { reading: null, error: 'Plik jest za duży (maks. 15 MB)' }
  try {
    const plain = isPdf && isEncryptedPdf(bytes) ? await pdfPlainText(bytes, MAX_PDF_PAGES) : null
    if (isPdf && isEncryptedPdf(bytes) && !plain)
      return { reading: null, error: 'PDF jest zabezpieczony i nie ma tekstu do odczytu' }
    const cut = !plain && isPdf ? await limitPdfPages(bytes, MAX_PDF_PAGES) : null
    const data = plain ? null : (cut?.bytes ?? bytes)
    await assertAiBudget(opts.company.id)
    const { text, usage } = await generateText({
      model: MODEL,
      abortSignal: AbortSignal.timeout(60_000),
      maxOutputTokens: 1_500,
      messages: [
        {
          role: 'user',
          content: plain
            ? [
                {
                  type: 'text',
                  text: `${PROMPT(opts.company)}\n\nTekst umowy:\n\n${maskPesel(plain.slice(0, 80_000))}`,
                },
              ]
            : [
                isPdf
                  ? { type: 'file', data: data!, mediaType: 'application/pdf' }
                  : { type: 'image', image: data!, mediaType: mime },
                { type: 'text', text: PROMPT(opts.company) + pagesPrompt(cut) },
              ],
        },
      ],
    })
    await recordAiTokens({ companyId: opts.company.id, userId: opts.userId, source: 'leases', model: MODEL, usage })
    const reading = parseContractJson(text)
    if (!reading) return { reading: null, error: 'Nie udało się odczytać umowy. Uzupełnij pola ręcznie.' }
    reading.notes = withPagesNote(cut, reading.notes)
    if (!reading.is_lease) return { reading, error: 'To nie wygląda na umowę leasingu. Sprawdź odczytane pola.' }
    return { reading }
  } catch (e) {
    console.error('[leases/read-contract]', (e as Error).message)
    return { reading: null, error: 'Odczyt umowy się nie udał. Uzupełnij pola ręcznie.' }
  }
}

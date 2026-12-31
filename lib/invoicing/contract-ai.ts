import { hasTaxIdLength } from '@/lib/country/ua/ids'
import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { recordAiTokens } from '@/lib/billing/usage'
import { z } from 'zod'
import { cleanNip } from './validators'
import { intOrNull, normalizeCosts, pctOrNull, type CostTerm } from './contract-terms'
import { round2 } from '@/lib/utils'
import { AI_MODELS } from '@/lib/ai/models'
import { isCut, limitPdfPages, type PagesRead } from '@/lib/pdf/limit-pages'

/**
 * Odczyt umowy z kontrahentem przez AI (Vercel AI Gateway): strony, numer, wartość,
 * kaucje gwarancyjne (krótko- i długoterminowa), potrącenia za koszty budowy i termin płatności.
 */

const MODELS = [process.env.CONTRACT_AI_MODEL, AI_MODELS.smart, process.env.DOCUMENT_AI_MODEL, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)
const MAX_BYTES = 20 * 1024 * 1024
const MAX_PDF_PAGES = 40
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

const Ai = z.object({
  is_contract: z.boolean().catch(true),
  counterparty_name: z.string().nullish(),
  counterparty_nip: z.string().nullish(),
  contract_number: z.string().nullish(),
  contract_date: z.string().nullish(),
  subject: z.string().nullish(),
  contract_value: z.number().nullish().catch(null),
  retention_base: z.enum(['gross', 'net']).catch('gross'),
  retention_short_percent: z.number().nullish().catch(null),
  retention_short_days: z.number().nullish().catch(null),
  retention_short_text: z.string().nullish(),
  retention_long_percent: z.number().nullish().catch(null),
  retention_long_months: z.number().nullish().catch(null),
  retention_long_text: z.string().nullish(),
  deductions: z.array(z.any()).catch([]),
  payment_days: z.number().nullish().catch(null),
  other_terms: z.string().nullish(),
  confidence: z.number().min(0).max(1).catch(0),
  note: z.string().nullish(),
})

export interface ContractReading {
  ai_status: 'ok' | 'to_verify' | 'failed'
  ai_note: string
  counterparty_name: string | null
  counterparty_nip: string | null
  contract_number: string | null
  contract_date: string | null
  subject: string | null
  contract_value: number | null
  retention_base: 'gross' | 'net'
  retention_short_percent: number | null
  retention_short_days: number | null
  retention_short_text: string | null
  retention_long_percent: number | null
  retention_long_months: number | null
  retention_long_text: string | null
  deductions: CostTerm[]
  payment_days: number | null
  other_terms: string | null
}

export const prompt = (
  company: { name: string; nip: string | null },
  coverage: PagesRead | null = null,
) => `Jesteś asystentem polskiego biura rachunkowego firmy budowlanej. ${
  isCut(coverage)
    ? `Załączony plik to tylko strony 1–${coverage.read} umowy, która ma ${coverage.pages} stron. Przeczytaj wszystkie załączone strony`
    : 'Przeczytaj CAŁĄ załączoną umowę (także aneksy i załączniki)'
} i wyciągnij warunki rozliczeń.
Nasza firma: "${company.name}"${company.nip ? `, NIP ${company.nip}` : ''}. Kontrahent to druga strona umowy (zwykle zamawiający / generalny wykonawca).

Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{
 "is_contract": czy to umowa (lub aneks) — true/false,
 "counterparty_name", "counterparty_nip": druga strona umowy,
 "contract_number": numer umowy albo null,
 "contract_date": data zawarcia "YYYY-MM-DD" albo null,
 "subject": przedmiot umowy w jednym zdaniu,
 "contract_value": wynagrodzenie (liczba) albo null,
 "retention_base": "net" gdy kaucje i potrącenia liczone są od wartości netto faktury, inaczej "gross",
 "retention_short_percent": % każdej faktury zatrzymywany jako kaucja / zabezpieczenie NALEŻYTEGO WYKONANIA (zwracane po odbiorze końcowym),
 "retention_short_days": po ilu dniach od odbioru końcowego zwracana jest ta kaucja (liczba dni; "30 dni" = 30, "14 dni" = 14) albo null,
 "retention_short_text": cytat / streszczenie zapisu o tej kaucji (z numerem paragrafu),
 "retention_long_percent": % każdej faktury zatrzymywany jako kaucja / zabezpieczenie usunięcia wad w okresie RĘKOJMI lub GWARANCJI,
 "retention_long_months": po ilu miesiącach od odbioru końcowego zwracana jest (okres rękojmi/gwarancji w miesiącach, np. 5 lat = 60) albo null,
 "retention_long_text": cytat / streszczenie zapisu o tej kaucji (z numerem paragrafu),
 "deductions": lista potrąceń kosztowych z każdej faktury, np. media (woda, prąd), zaplecze budowy, ochrona, sprzątanie, ubezpieczenie budowy, wywóz odpadów, koordynacja:
   [{ "label": krótka nazwa po ukraińsku, "mode": "percent" | "amount", "value": liczba (procent albo kwota w грн od każdej faktury), "base": "net" | "gross" }],
 "payment_days": termin płatności faktur w dniach albo null,
 "other_terms": inne warunki wpływające na płatności (kary umowne, zatrzymania, kaucja wnoszona gwarancją bankową itp.), krótko, albo null,
 "confidence": pewność odczytu od 0 do 1,
 "note": jedno krótkie zdanie po ukraińsku podsumowujące warunki
}
Zasady:
- Jeśli umowa podaje jedną kaucję, np. "10% wartości faktury, z czego 70% zwrot po odbiorze końcowym, 30% po upływie rękojmi", rozdziel ją: retention_short_percent = 7, retention_long_percent = 3.
- Jeśli jedna kaucja jest w całości zwracana po rękojmi, wpisz ją jako długoterminową, a krótkoterminową ustaw na null (i odwrotnie).
- Kaucja zastąpiona gwarancją bankową / ubezpieczeniową nie jest potrącana z faktur: opisz to w other_terms, a procent ustaw na null.
- Kar umownych nie wpisuj do deductions.
- Procent zapisuj jako liczbę, np. 5 (a nie 0.05). Nie zgaduj — brak danych to null.`

function parse(text: string) {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const r = Ai.safeParse(JSON.parse(m[0]))
    return r.success ? r.data : null
  } catch {
    return null
  }
}

const str = (s: string | null | undefined, max = 500) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  return v || null
}
const isoDate = (s: string | null | undefined) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null

/**
 * Zamienia odpowiedź modelu na pola umowy (z walidacją zakresów). Umowa ucięta do pierwszych stron nigdy nie jest
 * „odczytana”: warunki mógł zmienić aneks na dalszych stronach, więc zostaje do sprawdzenia z podanym zakresem.
 */
export function toReading(ai: z.infer<typeof Ai>, coverage: PagesRead | null = null): ContractReading {
  const nip = cleanNip(ai.counterparty_nip)
  const value =
    typeof ai.contract_value === 'number' && ai.contract_value > 0 && ai.contract_value < 1e12
      ? round2(ai.contract_value)
      : null
  const reading: ContractReading = {
    ai_status: 'to_verify',
    ai_note: '',
    counterparty_name: str(ai.counterparty_name, 300),
    counterparty_nip: hasTaxIdLength(nip) ? nip : null,
    contract_number: str(ai.contract_number, 100),
    contract_date: isoDate(ai.contract_date),
    subject: str(ai.subject, 500),
    contract_value: value,
    retention_base: ai.retention_base,
    retention_short_percent: pctOrNull(ai.retention_short_percent),
    retention_short_days: intOrNull(ai.retention_short_days, 3650),
    retention_short_text: str(ai.retention_short_text, 1000),
    retention_long_percent: pctOrNull(ai.retention_long_percent),
    retention_long_months: intOrNull(ai.retention_long_months, 600),
    retention_long_text: str(ai.retention_long_text, 1000),
    deductions: normalizeCosts(ai.deductions),
    payment_days: intOrNull(ai.payment_days, 365),
    other_terms: str(ai.other_terms, 2000),
  }
  const found = !!(reading.retention_short_percent || reading.retention_long_percent || reading.deductions.length)
  if (!ai.is_contract) {
    reading.ai_note = 'To nie wygląda na umowę — sprawdź plik i uzupełnij warunki ręcznie'
  } else if (!found) {
    reading.ai_note = str(ai.note, 300) ?? 'W umowie nie znaleziono kaucji ani potrąceń — sprawdź i uzupełnij ręcznie'
  } else {
    reading.ai_status = ai.confidence >= 0.8 ? 'ok' : 'to_verify'
    reading.ai_note = str(ai.note, 300) ?? 'Odczytano warunki umowy'
  }
  if (isCut(coverage)) {
    reading.ai_status = 'to_verify'
    reading.ai_note = `Przeczytano strony 1–${coverage.read} z ${coverage.pages}. Resztę (np. aneksy) sprawdź ręcznie. ${reading.ai_note}`
  }
  return reading
}

/** Czyta umowę. Nigdy nie rzuca: przy błędzie zwraca status 'failed'. */
export async function analyzeContract(opts: {
  file: { bytes: Uint8Array; mime: string }
  company: { name: string; nip: string | null }
  companyId?: string | null
}): Promise<Pick<ContractReading, 'ai_status' | 'ai_note'> & Partial<ContractReading>> {
  const { bytes, mime } = opts.file
  const isPdf = mime === 'application/pdf'
  if (!isPdf && !IMAGE_TYPES.includes(mime))
    return { ai_status: 'failed', ai_note: 'Automatycznie czytamy umowy w PDF albo jako zdjęcie (JPG, PNG)' }
  if (bytes.length > MAX_BYTES)
    return { ai_status: 'failed', ai_note: 'Plik jest za duży do automatycznego odczytu (limit 20 MB)' }
  let data: Uint8Array
  let coverage: PagesRead | null = null
  try {
    if (isPdf) {
      const cut = await limitPdfPages(bytes, MAX_PDF_PAGES)
      data = cut.bytes
      coverage = cut
    } else data = bytes
  } catch {
    return { ai_status: 'failed', ai_note: 'Nie udało się otworzyć pliku PDF' }
  }
  for (const model of MODELS) {
    try {
      await assertAiBudget(opts.companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(50_000),
        maxOutputTokens: 2_500,
        messages: [
          {
            role: 'user',
            content: [
              isPdf
                ? { type: 'file', data, mediaType: 'application/pdf' }
                : { type: 'image', image: data, mediaType: mime },
              { type: 'text', text: prompt(opts.company, coverage) },
            ],
          },
        ],
      })
      await recordAiTokens({ companyId: opts.companyId, source: 'contracts', model: String(model), usage })
      const ai = parse(text)
      if (ai) return toReading(ai, coverage)
    } catch (e) {
      console.error('[contract-ai]', model, e instanceof Error ? e.message : e)
    }
  }
  return { ai_status: 'failed', ai_note: 'Nie udało się automatycznie odczytać umowy — uzupełnij warunki ręcznie' }
}

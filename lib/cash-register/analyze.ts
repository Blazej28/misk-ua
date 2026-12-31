import { hasCompanyCodeLength } from '@/lib/country/ua/ids'
import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { recordAiTokens } from '@/lib/billing/usage'
import { z } from 'zod'
import { isEncryptedPdf, pdfPlainText } from '@/lib/pdf/text'
import { isIsoDate, type CashReportInput } from './core'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Odczyt raportu z kasy fiskalnej przez AI: raport miesięczny / okresowy, raporty dobowe
 * (także kilka na jednym zdjęciu albo w jednym PDF) i zestawienia paragonów z programu kasowego.
 */

const MODEL = process.env.CASH_REPORT_AI_MODEL || process.env.DOCUMENT_AI_MODEL || AI_MODELS.fast
const MAX_BYTES = 10 * 1024 * 1024
const MAX_PDF_PAGES = 31
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

const num = z
  .preprocess(v => (typeof v === 'string' ? Number(v.replace(/\s/g, '').replace(',', '.')) : v), z.number().finite())
  .nullish()
  .catch(null)

const Line = z.object({
  rate: z.string().nullish().catch(null),
  net: num,
  vat: num,
  gross: num,
})

const Report = z.object({
  type: z.enum(['monthly', 'daily', 'periodic', 'summary']).catch('monthly'),
  date_from: z.string().nullish().catch(null),
  date_to: z.string().nullish().catch(null),
  report_number: z.string().nullish().catch(null),
  register_number: z.string().nullish().catch(null),
  receipts_count: num,
  gross_total: num,
  cancelled_count: num,
  cancelled_total: num,
  lines: z.array(Line).catch([]),
})

const Result = z.object({
  is_cash_report: z.boolean().catch(true),
  seller_nip: z.string().nullish().catch(null),
  reports: z.array(Report).catch([]),
  confidence: z.number().min(0).max(1).catch(0.5),
  note: z.string().nullish().catch(null),
})

const PROMPT = `Jesteś asystentem ukraińskiego biura księgowego. Na załączonym pliku jest wydruk z РРО/ПРРО (Z-звіт dobowy, periodyczny lub miesięczny) albo zestawienie sprzedaży paragonowej z programu kasowego / terminala.
Odczytaj każdy raport osobno. Jeśli na zdjęciu lub w PDF jest kilka raportów dobowych, zwróć każdy jako osobny element.

Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{
 "is_cash_report": true gdy to raport z kasy / zestawienie sprzedaży z paragonów, false gdy to coś innego,
 "seller_nip": kod podatnika z nagłówka wydruku (ЄДРПОУ / РНОКПП / ІПН, tylko cyfry) albo null,
 "reports": [
  {
   "type": "monthly" (raport miesięczny) | "daily" (raport dobowy) | "periodic" (raport okresowy za inny okres) | "summary" (zestawienie z programu, nie raport fiskalny),
   "date_from": pierwszy dzień sprzedaży objętej raportem "YYYY-MM-DD",
   "date_to": ostatni dzień sprzedaży objętej raportem "YYYY-MM-DD" (dla raportu dobowego ten sam dzień co date_from; to NIE jest data wydruku, jeśli raport podaje okres),
   "report_number": numer raportu (np. "Raport dobowy nr 0123") albo null,
   "register_number": numer unikatowy kasy (np. "ABC 12345678") albo null,
   "receipts_count": liczba paragonów fiskalnych albo null,
   "gross_total": "Загальний оборот" / "Сума" / "Всього реалізація" albo null,
   "cancelled_count": liczba paragonów anulowanych albo null,
   "cancelled_total": wartość paragonów anulowanych albo null,
   "lines": [ { "rate": "20" | "14" | "7" | "0" | "zw", "net": netto albo null, "vat": ПДВ albo null, "gross": sprzedaż brutto w tej stawce albo null } ]
  }
 ],
 "confidence": pewność odczytu kwot od 0 do 1,
 "note": jedno krótkie zdanie po ukraińsku, jeśli coś jest nieczytelne, inaczej null
}
Na Z-звіт: "Оборот А" to sprzedaż brutto (z ПДВ) przy literze А, "ПДВ А" to podatek. Litery każda kasa przypisuje sama, więc zawsze użyj procentu wydrukowanego przy literze (np. "ПДВ А 20%"); sprzedaż без ПДВ albo звільнена to "zw". Zwroty (повернення) odejmij tylko wtedy, gdy raport podaje obrót po zwrotach. Pomiń stawki z zerową sprzedażą.
Kwoty jako liczby z kropką dziesiętną. Nie zgaduj — brak danych to null.`

export interface CashReportReading {
  ok: boolean
  reports: CashReportInput[]
  /** Uwaga do sprawdzenia przez użytkownika (niepewny odczyt, inny NIP itp.) */
  verifyNote: string | null
  error?: string
}

function parseJson(text: string) {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const r = Result.safeParse(JSON.parse(m[0]))
    return r.success ? r.data : null
  } catch {
    return null
  }
}

async function firstPages(buf: Uint8Array): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib')
  const src = await PDFDocument.load(buf, { ignoreEncryption: true })
  if (src.getPageCount() <= MAX_PDF_PAGES) return buf
  const out = await PDFDocument.create()
  const pages = await out.copyPages(
    src,
    Array.from({ length: MAX_PDF_PAGES }, (_, i) => i),
  )
  pages.forEach(p => out.addPage(p))
  return out.save()
}

const cleanNip = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

/** Odczytuje raport(y) z pliku. Nigdy nie rzuca. */
export async function readCashReport(opts: {
  file: { bytes: Uint8Array; mime: string; name: string }
  companyNip: string | null
  companyId?: string | null
}): Promise<CashReportReading> {
  const { bytes, mime } = opts.file
  const isPdf = mime === 'application/pdf'
  const fail = (error: string): CashReportReading => ({ ok: false, reports: [], verifyNote: null, error })
  if (!isPdf && !IMAGE_TYPES.includes(mime)) return fail('Raport z kasy odczytujemy ze zdjęcia (JPG, PNG) albo z PDF.')
  if (bytes.length > MAX_BYTES) return fail('Plik jest za duży do odczytu (do 10 MB).')
  try {
    const encrypted = isPdf && isEncryptedPdf(bytes)
    const plain = encrypted ? await pdfPlainText(bytes, MAX_PDF_PAGES) : null
    if (encrypted && !plain) return fail('PDF jest zabezpieczony i nie ma tekstu do odczytu.')
    const data = plain ? null : isPdf ? await firstPages(bytes) : bytes
    await assertAiBudget(opts.companyId)
    const { text, usage } = await generateText({
      model: MODEL,
      abortSignal: AbortSignal.timeout(60_000),
      maxOutputTokens: 6_000,
      messages: [
        {
          role: 'user',
          content: plain
            ? [{ type: 'text', text: `${PROMPT}\n\nTekst wydruku:\n\n${plain.slice(0, 80_000)}` }]
            : [
                isPdf
                  ? { type: 'file', data: data!, mediaType: 'application/pdf' }
                  : { type: 'image', image: data!, mediaType: mime },
                { type: 'text', text: PROMPT },
              ],
        },
      ],
    })
    await recordAiTokens({ companyId: opts.companyId, source: 'documents', model: MODEL, usage })
    const ai = parseJson(text)
    if (!ai) return fail('Nie udało się odczytać raportu. Wpisz kwoty ręcznie.')
    if (!ai.is_cash_report && !ai.reports.length) return fail('To nie wygląda na raport z kasy fiskalnej.')
    const reports: CashReportInput[] = []
    for (const r of ai.reports) {
      const from = isIsoDate(r.date_from) ? r.date_from : isIsoDate(r.date_to) ? r.date_to : null
      const to = isIsoDate(r.date_to) ? r.date_to : from
      if (!from || !to) continue
      reports.push({
        report_type: r.type,
        date_from: from <= to ? from : to,
        date_to: from <= to ? to : from,
        report_number: r.report_number,
        register_number: r.register_number,
        receipts_count: r.receipts_count,
        gross_total: r.gross_total,
        cancelled_count: r.cancelled_count,
        cancelled_total: r.cancelled_total,
        vat_breakdown: r.lines.map(l => ({
          rate: (l.rate ?? '') as never,
          net: l.net ?? undefined,
          vat: l.vat ?? undefined,
          gross: l.gross ?? undefined,
        })),
      })
    }
    if (!reports.length) return fail('Na raporcie nie widać okresu sprzedaży. Wpisz daty i kwoty ręcznie.')
    const notes: string[] = []
    if (ai.confidence < 0.8)
      notes.push(ai.note ? `Niepewny odczyt: ${ai.note}` : 'Niepewny odczyt: porównaj kwoty z wydrukiem')
    const nip = cleanNip(ai.seller_nip)
    const own = cleanNip(opts.companyNip)
    if (hasCompanyCodeLength(nip) && hasCompanyCodeLength(own) && nip !== own)
      notes.push(`Na raporcie jest NIP ${nip}, inny niż NIP firmy`)
    return { ok: true, reports, verifyNote: notes.length ? notes.join('. ') : null }
  } catch (e) {
    console.error('[cash-register/analyze] AI error', e instanceof Error ? e.message : e)
    return fail('Nie udało się odczytać raportu. Wpisz kwoty ręcznie.')
  }
}

import { generateText } from '@/lib/ai/private'
import { z } from 'zod'
import { recordAiTokens } from '@/lib/billing/usage'

/**
 * Odczyt AI dokumentu kadrowego (PDF albo zdjęcie): jaki to dokument, kogo dotyczy, co z nim zrobić i do kiedy.
 * Przy umowie także numer, daty, stawka i czy są już podpisy obu stron.
 * Wynik służy do dopasowania pliku do osoby z kartoteki i do listy spraw dla pracodawcy i księgowej.
 */

/** Rodzaje dokumentów w kartotece (te same wartości co w bazie, attendance_worker_documents.kind). */
export const HR_DOC_KINDS = ['contract', 'annex', 'pit2', 'statement', 'id', 'medical', 'garnishment', 'sick_leave', 'termination', 'work_certificate', 'training', 'leave_request', 'other'] as const
export type HrDocKind = (typeof HR_DOC_KINDS)[number]
/** Pisma, o których od razu powiadamiamy księgową (wpływają na wynagrodzenie, ZUS albo terminy). */
export const ALWAYS_IMPORTANT: HrDocKind[] = ['garnishment', 'termination', 'sick_leave']

/**
 * Umowa i aneks to nie „pismo do obsługi”: ich datą jest koniec obowiązywania umowy (nie termin
 * zgłoszenia do ZUS ani inny krok z listy), a pilnowaniem zajmuje się stan podpisu i przypomnienia o końcu umowy.
 */
export function docDeadline(kind: string, d: { deadline?: string | null; important?: boolean; contract_end?: string | null }) {
  if (kind === 'contract' || kind === 'annex') return { deadline: d.contract_end ?? null, important: false }
  return { deadline: d.deadline ?? null, important: !!d.important }
}

const MODELS = [process.env.HR_CONTRACT_AI_MODEL, process.env.DOCUMENT_AI_MODEL, 'anthropic/claude-haiku-5.5', 'anthropic/claude-sonnet-5.5'].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)
export const HR_CONTRACT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const MAX_PDF_PAGES = 12

const Ai = z.object({
  is_contract: z.boolean().catch(true),
  doc_kind: z.enum(HR_DOC_KINDS).catch('other'),
  summary: z.string().nullish().catch(null),
  actions: z.array(z.string()).catch([]),
  deadline: z.string().nullish().catch(null),
  important: z.boolean().catch(false),
  first_name: z.string().nullish().catch(null),
  last_name: z.string().nullish().catch(null),
  pesel: z.string().nullish().catch(null),
  contract_kind: z.enum(['civil_law', 'employment_contract', 'task_order', 'annex', 'other']).nullish().catch(null),
  contract_number: z.string().nullish().catch(null),
  contract_date: z.string().nullish().catch(null),
  contract_start: z.string().nullish().catch(null),
  contract_end: z.string().nullish().catch(null),
  hourly_rate: z.number().nullish().catch(null),
  signatures: z.enum(['none', 'one', 'both']).catch('none'),
  confidence: z.number().min(0).max(1).catch(0),
})

export interface HrContractReading {
  ok: boolean
  note: string
  is_contract: boolean
  doc_kind: HrDocKind
  summary: string | null
  actions: string[]
  deadline: string | null
  important: boolean
  first_name: string | null
  last_name: string | null
  pesel: string | null
  contract_kind: string | null
  contract_number: string | null
  contract_date: string | null
  contract_start: string | null
  contract_end: string | null
  hourly_rate: number | null
  signed_by_both: boolean
}

const EMPTY: Omit<HrContractReading, 'ok' | 'note'> = {
  is_contract: true,
  doc_kind: 'other',
  summary: null,
  actions: [],
  deadline: null,
  important: false,
  first_name: null,
  last_name: null,
  pesel: null,
  contract_kind: null,
  contract_number: null,
  contract_date: null,
  contract_start: null,
  contract_end: null,
  hourly_rate: null,
  signed_by_both: false,
}

const PROMPT = (company: string) => `Jesteś doświadczoną specjalistką kadr i płac w polskim biurze rachunkowym. Pracodawca "${company}" wgrał dokument do kartoteki pracownika / zleceniobiorcy.
Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{
 "doc_kind": jeden z: "contract" (umowa zlecenia / o pracę / o dzieło), "annex" (aneks), "pit2" (PIT-2 / oświadczenie do zaliczek), "statement" (inne oświadczenie pracownika, np. do ZUS, o statusie studenta), "id" (dokument tożsamości, karta pobytu, zezwolenie na pracę), "medical" (orzeczenie lekarskie medycyny pracy), "garnishment" (zajęcie wynagrodzenia / wierzytelności przez komornika lub urząd skarbowy, ZUS), "sick_leave" (zwolnienie lekarskie L4 / e-ZLA), "termination" (wypowiedzenie, rozwiązanie umowy, porozumienie stron), "work_certificate" (świadectwo pracy), "training" (szkolenie BHP, uprawnienia, certyfikat), "leave_request" (wniosek urlopowy), "other",
 "is_contract": true gdy to umowa albo aneks,
 "first_name", "last_name": imię i nazwisko PRACOWNIKA / ZLECENIOBIORCY, którego dotyczy dokument (przy zajęciu komorniczym: dłużnika; nie właściciela firmy, nie komornika),
 "pesel": PESEL tej osoby (11 cyfr) albo null,
 "summary": 1–2 zdania po polsku: co to za dokument i najważniejsze dane (np. kto zajmuje, sygnatura, kwota długu, okres zwolnienia),
 "actions": lista 1–5 krótkich, konkretnych kroków dla pracodawcy i księgowej, po polsku (np. przy zajęciu: "Odpowiedz komornikowi w 7 dni od doręczenia (oświadczenie o zatrudnieniu i wynagrodzeniu)", "Potrącaj z wynagrodzenia z zachowaniem kwoty wolnej (art. 87–87¹ KP; przy zleceniu art. 833 KPC)", "Przekazuj potrącone kwoty na rachunek komornika z sygnaturą sprawy"; przy L4: rozliczenie wynagrodzenia chorobowego / zasiłku; przy wypowiedzeniu: koniec umowy, świadectwo pracy, wyrejestrowanie z ZUS),
 "deadline": najbliższy termin do dotrzymania "YYYY-MM-DD" (np. odpowiedź komornikowi liczona od daty dokumentu lub doręczenia, koniec okresu wypowiedzenia, koniec L4) albo null,
 "important": true gdy dokument wymaga działania księgowej lub ma termin (zajęcia, wypowiedzenia, L4, pisma z urzędów) — false dla zwykłych dokumentów do archiwum,
 "contract_kind": przy umowie "civil_law" | "employment_contract" | "task_order" | "annex" | "other", inaczej null,
 "contract_number": numer umowy dokładnie jak w dokumencie albo null,
 "contract_date": data zawarcia "YYYY-MM-DD" albo null,
 "contract_start": od kiedy umowa obowiązuje "YYYY-MM-DD" (jeśli nie podano osobno, data zawarcia) albo null,
 "contract_end": do kiedy obowiązuje "YYYY-MM-DD"; null przy umowie na czas nieokreślony,
 "hourly_rate": stawka brutto za godzinę w zł (liczba) albo null,
 "signatures": "both" gdy widać odręczne (lub kwalifikowane elektroniczne) podpisy OBU stron, "one" gdy jednej, "none" gdy brak,
 "confidence": pewność odczytu od 0 do 1
}
Nie zgaduj — brak danych to null.`

const str = (s: string | null | undefined, max = 120) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null
const isoDate = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null)

export function toHrReading(raw: unknown): HrContractReading | null {
  const r = Ai.safeParse(raw)
  if (!r.success) return null
  const a = r.data
  const pesel = (a.pesel ?? '').replace(/\D/g, '')
  const rate = typeof a.hourly_rate === 'number' && a.hourly_rate > 0 && a.hourly_rate < 10000 ? Math.round(a.hourly_rate * 100) / 100 : null
  const reading: HrContractReading = {
    ok: true,
    note: '',
    is_contract: a.is_contract || a.doc_kind === 'contract' || a.doc_kind === 'annex',
    doc_kind: a.doc_kind,
    summary: str(a.summary, 600),
    actions: a.actions.map(x => str(x, 300)).filter((x): x is string => !!x).slice(0, 6),
    ...docDeadline(a.doc_kind, {
      deadline: isoDate(a.deadline),
      important: a.important || ALWAYS_IMPORTANT.includes(a.doc_kind),
      contract_end: isoDate(a.contract_end) && (!isoDate(a.contract_start) || isoDate(a.contract_end)! >= isoDate(a.contract_start)!) ? isoDate(a.contract_end) : null,
    }),
    first_name: str(a.first_name, 100),
    last_name: str(a.last_name, 100),
    pesel: pesel.length === 11 ? pesel : null,
    contract_kind: a.contract_kind ?? null,
    contract_number: str(a.contract_number, 100),
    contract_date: isoDate(a.contract_date),
    contract_start: isoDate(a.contract_start),
    contract_end: isoDate(a.contract_end),
    hourly_rate: rate,
    signed_by_both: a.signatures === 'both',
  }
  if (reading.contract_end && reading.contract_start && reading.contract_end < reading.contract_start) reading.contract_end = null
  reading.note = a.confidence < 0.6 ? 'Odczyt niepewny, sprawdź dane' : ''
  return reading
}

async function limitPages(buf: Uint8Array): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib')
  const src = await PDFDocument.load(buf, { ignoreEncryption: true })
  if (src.getPageCount() <= MAX_PDF_PAGES) return buf
  const out = await PDFDocument.create()
  const pages = await out.copyPages(src, Array.from({ length: MAX_PDF_PAGES }, (_, i) => i))
  pages.forEach(p => out.addPage(p))
  return out.save()
}

/** Czyta umowę. Nigdy nie rzuca: przy błędzie zwraca ok=false i puste pola. */
export async function readHrDocument(opts: { bytes: Uint8Array; mime: string; company: string; companyId: string }): Promise<HrContractReading> {
  const { bytes, mime } = opts
  if (!HR_CONTRACT_TYPES.includes(mime)) return { ...EMPTY, ok: false, note: 'Automatycznie czytamy PDF i zdjęcia (JPG, PNG). Wybierz osobę ręcznie.' }
  const isPdf = mime === 'application/pdf'
  let data: Uint8Array
  try {
    data = isPdf ? await limitPages(bytes) : bytes
  } catch {
    return { ...EMPTY, ok: false, note: 'Nie udało się otworzyć pliku PDF' }
  }
  for (const model of MODELS) {
    try {
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(45_000),
        maxOutputTokens: 1_500,
        messages: [
          {
            role: 'user',
            content: [
              isPdf ? { type: 'file', data, mediaType: 'application/pdf' } : { type: 'image', image: data, mediaType: mime },
              { type: 'text', text: PROMPT(opts.company) },
            ],
          },
        ],
      })
      await recordAiTokens({ companyId: opts.companyId, source: 'hr-contracts', model: String(model), usage })
      const m = text.match(/\{[\s\S]*\}/)
      const reading = m ? toHrReading(JSON.parse(m[0])) : null
      if (reading) return reading
    } catch (e) {
      console.error('[hr-contract-ai]', model, e instanceof Error ? e.message : e)
    }
  }
  return { ...EMPTY, ok: false, note: 'Nie udało się odczytać dokumentu. Wybierz osobę i rodzaj ręcznie.' }
}

export type HrDocReading = HrContractReading

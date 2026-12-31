import { generateText } from '@/lib/ai/private'
import { assertAiBudget } from '@/lib/ai/budget'
import { z } from 'zod'
import { recordAiTokens } from '@/lib/billing/usage'
import { EMPLOYMENT_KIND_LABELS, type EmploymentKind } from './templates'
import { AI_MODELS } from '@/lib/ai/models'
import { limitPdfPages, pagesPrompt, withPagesNote, type PagesRead } from '@/lib/pdf/limit-pages'

/**
 * Odczyt AI dokumentu kadrowego (PDF albo zdjęcie): jaki to dokument, kogo dotyczy, co z nim zrobić i do kiedy.
 * Przy umowie także numer, daty, stawka i czy są już podpisy obu stron.
 * Wynik służy do dopasowania pliku do osoby z kartoteki i do listy spraw dla pracodawcy i księgowej.
 */

/** Rodzaje dokumentów w kartotece (te same wartości co w bazie, attendance_worker_documents.kind). */
export const HR_DOC_KINDS = [
  'contract',
  'annex',
  'pit2',
  'statement',
  'id',
  'medical',
  'garnishment',
  'sick_leave',
  'termination',
  'work_certificate',
  'training',
  'leave_request',
  'other',
  'height_work',
  'psychotech',
  'sanitary',
  'license',
  'udt_operator',
  'sep',
  'driving_license',
  'operator_authorization',
  'certificate',
  'diploma',
  'residence_card',
  'work_permit',
  'passport',
  'driver_card',
  'driver_qualification',
  'driver_attestation',
] as const
export type HrDocKind = (typeof HR_DOC_KINDS)[number]
/** Pisma, o których od razu powiadamiamy księgową (wpływają na wynagrodzenie, ZUS albo terminy). */
export const ALWAYS_IMPORTANT: HrDocKind[] = ['garnishment', 'termination', 'sick_leave']

/**
 * Umowa i aneks to nie „pismo do obsługi”: ich datą jest koniec obowiązywania umowy (nie termin
 * zgłoszenia do ZUS ani inny krok z listy), a pilnowaniem zajmuje się stan podpisu i przypomnienia o końcu umowy.
 */
export function docDeadline(
  kind: string,
  d: { deadline?: string | null; important?: boolean; contract_end?: string | null },
) {
  if (kind === 'contract' || kind === 'annex') return { deadline: d.contract_end ?? null, important: false }
  return { deadline: d.deadline ?? null, important: !!d.important }
}

const MODELS = [
  process.env.HR_CONTRACT_AI_MODEL,
  process.env.DOCUMENT_AI_MODEL,
  AI_MODELS.fast,
  AI_MODELS.smart,
].filter((m, i, a): m is string => !!m && a.indexOf(m) === i)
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
  employment_kind: z.enum(['trial', 'fixed', 'indefinite']).nullish().catch(null),
  contract_number: z.string().nullish().catch(null),
  contract_date: z.string().nullish().catch(null),
  contract_start: z.string().nullish().catch(null),
  contract_end: z.string().nullish().catch(null),
  hourly_rate: z.number().nullish().catch(null),
  signatures: z.enum(['none', 'one', 'both']).catch('none'),
  title: z.string().nullish().catch(null),
  doc_number: z.string().nullish().catch(null),
  issued_on: z.string().nullish().catch(null),
  valid_until: z.string().nullish().catch(null),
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
  /** umowa o pracę: na okres próbny / na czas określony / na czas nieokreślony */
  employment_kind: EmploymentKind | null
  contract_number: string | null
  contract_date: string | null
  contract_start: string | null
  contract_end: string | null
  hourly_rate: number | null
  signed_by_both: boolean
  /** Dokumenty dodatkowe (badania, uprawnienia, karta pobytu…): krótka nazwa, numer, daty. */
  title: string | null
  doc_number: string | null
  issued_on: string | null
  valid_until: string | null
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
  employment_kind: null,
  contract_number: null,
  contract_date: null,
  contract_start: null,
  contract_end: null,
  hourly_rate: null,
  signed_by_both: false,
  title: null,
  doc_number: null,
  issued_on: null,
  valid_until: null,
}

const PROMPT = (
  company: string,
) => `Jesteś doświadczoną specjalistką kadr i płac w polskim biurze rachunkowym. Pracodawca "${company}" wgrał dokument do kartoteki pracownika / zleceniobiorcy.
Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{
 "doc_kind": jeden z: "contract" (umowa zlecenia / o pracę / o dzieło), "annex" (aneks), "pit2" (PIT-2 / oświadczenie do zaliczek), "statement" (inne oświadczenie pracownika, np. do ZUS, o statusie studenta), "id" (dowód osobisty), "passport" (paszport), "residence_card" (karta pobytu, wiza, decyzja o pobycie), "work_permit" (zezwolenie na pracę, oświadczenie o powierzeniu pracy, powiadomienie o pracy obywatela Ukrainy), "medical" (orzeczenie lekarskie medycyny pracy: wstępne, okresowe, kontrolne), "height_work" (orzeczenie o zdolności do pracy na wysokości), "psychotech" (badania psychotechniczne kierowcy / operatora), "sanitary" (orzeczenie do celów sanitarno-epidemiologicznych), "udt_operator" (посвідчення про перевірку знань оператора устаткування підвищеної небезпеки: навантажувач, кран, кран-маніпулятор, підйомник, стропальник; w "title" вид устаткування), "sep" (посвідчення з електробезпеки, група допуску), "driving_license" (посвідчення водія; w "title" категорії, np. "Посвідчення водія B, C, CE"), "operator_authorization" (наказ / розпорядження роботодавця про допуск до роботи на конкретному устаткуванні; w "title" устаткування), "license" (inne uprawnienia zawodowe: зварник, машиніст екскаватора), "certificate" (certyfikat), "diploma" (dyplom, świadectwo ukończenia szkoły lub kursu zawodowego), "garnishment" (zajęcie wynagrodzenia / wierzytelności przez komornika lub urząd skarbowy, ZUS), "sick_leave" (zwolnienie lekarskie L4 / e-ZLA), "termination" (wypowiedzenie, rozwiązanie umowy, porozumienie stron), "work_certificate" (świadectwo pracy), "training" (zaświadczenie o szkoleniu BHP lub innym szkoleniu), "leave_request" (wniosek urlopowy), "other",
 "is_contract": true gdy to umowa albo aneks,
 "first_name", "last_name": imię i nazwisko PRACOWNIKA / ZLECENIOBIORCY, którego dotyczy dokument (przy zajęciu komorniczym: dłużnika; nie właściciela firmy, nie komornika),
 "pesel": PESEL tej osoby (11 cyfr) albo null,
 "summary": 1–2 zdania po ukraińsku: co to za dokument i najważniejsze dane (np. kto zajmuje, sygnatura, kwota długu, okres zwolnienia),
 "actions": lista 1–5 krótkich, konkretnych kroków dla pracodawcy i księgowej, po ukraińsku (np. przy zajęciu: "Odpowiedz komornikowi w 7 dni od doręczenia (oświadczenie o zatrudnieniu i wynagrodzeniu)", "Potrącaj z wynagrodzenia z zachowaniem kwoty wolnej (art. 87–87¹ KP; przy zleceniu art. 833 KPC)", "Przekazuj potrącone kwoty na rachunek komornika z sygnaturą sprawy"; przy L4: rozliczenie wynagrodzenia chorobowego / zasiłku; przy wypowiedzeniu: koniec umowy, świadectwo pracy, wyrejestrowanie z ZUS),
 "deadline": najbliższy termin do dotrzymania "YYYY-MM-DD" (np. odpowiedź komornikowi liczona od daty dokumentu lub doręczenia, koniec okresu wypowiedzenia, koniec L4) albo null,
 "important": true gdy dokument wymaga działania księgowej lub ma termin (zajęcia, wypowiedzenia, L4, pisma z urzędów) — false dla zwykłych dokumentów do archiwum,
 "contract_kind": przy umowie "civil_law" | "employment_contract" | "task_order" | "annex" | "other", inaczej null,
 "employment_kind": przy umowie o pracę jej rodzaj: "trial" (na okres próbny / ze skúšobnou dobou jako osobna krótka umowa / з випробуванням), "fixed" (na czas określony / na dobu určitú / строковий), "indefinite" (na czas nieokreślony / na dobu neurčitú / безстроковий); inaczej null,
 "contract_number": numer umowy dokładnie jak w dokumencie albo null,
 "contract_date": data zawarcia "YYYY-MM-DD" albo null,
 "contract_start": od kiedy umowa obowiązuje "YYYY-MM-DD" (jeśli nie podano osobno, data zawarcia) albo null,
 "contract_end": do kiedy obowiązuje "YYYY-MM-DD"; null przy umowie na czas nieokreślony,
 "hourly_rate": stawka brutto za godzinę w грн (liczba) albo null,
 "signatures": "both" gdy widać odręczne (lub kwalifikowane elektroniczne) podpisy OBU stron, "one" gdy jednej, "none" gdy brak,
 "title": przy badaniach, uprawnieniach, certyfikatach, dyplomach i dokumentach pobytowych krótka nazwa jak w dokumencie (np. "Uprawnienia SEP E do 1 kV", "Karta pobytu czasowego i pracy"), inaczej null,
 "doc_number": numer dokumentu / zaświadczenia / karty albo null,
 "issued_on": data wydania "YYYY-MM-DD" albo null,
 "valid_until": do kiedy dokument jest ważny "YYYY-MM-DD" (np. "ważne do", "data następnego badania", "data ważności") albo null, gdy bezterminowy,
 "confidence": pewność odczytu od 0 do 1
}
Nie zgaduj — brak danych to null.`

const str = (s: string | null | undefined, max = 120) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null
const isoDate = (s: string | null | undefined) =>
  s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null

export function toHrReading(raw: unknown): HrContractReading | null {
  const r = Ai.safeParse(raw)
  if (!r.success) return null
  const a = r.data
  const pesel = (a.pesel ?? '').replace(/\D/g, '')
  const rate =
    typeof a.hourly_rate === 'number' && a.hourly_rate > 0 && a.hourly_rate < 10000
      ? Math.round(a.hourly_rate * 100) / 100
      : null
  const reading: HrContractReading = {
    ok: true,
    note: '',
    is_contract: a.is_contract || a.doc_kind === 'contract' || a.doc_kind === 'annex',
    doc_kind: a.doc_kind,
    summary: str(a.summary, 600),
    actions: a.actions
      .map(x => str(x, 300))
      .filter((x): x is string => !!x)
      .slice(0, 6),
    ...docDeadline(a.doc_kind, {
      deadline: isoDate(a.deadline),
      important: a.important || ALWAYS_IMPORTANT.includes(a.doc_kind),
      contract_end:
        isoDate(a.contract_end) &&
        (!isoDate(a.contract_start) || isoDate(a.contract_end)! >= isoDate(a.contract_start)!)
          ? isoDate(a.contract_end)
          : null,
    }),
    first_name: str(a.first_name, 100),
    last_name: str(a.last_name, 100),
    pesel: pesel.length === 11 ? pesel : null,
    contract_kind: a.contract_kind ?? null,
    employment_kind:
      a.contract_kind === 'employment_contract'
        ? (a.employment_kind ?? (isoDate(a.contract_end) ? null : 'indefinite'))
        : null,
    contract_number: str(a.contract_number, 100),
    contract_date: isoDate(a.contract_date),
    contract_start: isoDate(a.contract_start),
    contract_end: isoDate(a.contract_end),
    hourly_rate: rate,
    signed_by_both: a.signatures === 'both',
    title: str(a.title, 160),
    doc_number: str(a.doc_number, 80),
    issued_on: isoDate(a.issued_on),
    valid_until: isoDate(a.valid_until),
  }
  if (reading.valid_until && reading.issued_on && reading.valid_until < reading.issued_on) reading.valid_until = null
  if (reading.contract_end && reading.contract_start && reading.contract_end < reading.contract_start)
    reading.contract_end = null
  // rodzaj umowy o pracę widać od razu w opisie pliku
  if (
    reading.employment_kind &&
    reading.summary &&
    !reading.summary.toLowerCase().includes(EMPLOYMENT_KIND_LABELS[reading.employment_kind].toLowerCase())
  ) {
    reading.summary = `${EMPLOYMENT_KIND_LABELS[reading.employment_kind]}. ${reading.summary}`.slice(0, 600)
  }
  reading.note = a.confidence < 0.6 ? 'Odczyt niepewny, sprawdź dane' : ''
  return reading
}

/** Czyta umowę. Nigdy nie rzuca: przy błędzie zwraca ok=false i puste pola. */
export async function readHrDocument(opts: {
  bytes: Uint8Array
  mime: string
  company: string
  companyId: string
}): Promise<HrContractReading> {
  const { bytes, mime } = opts
  if (!HR_CONTRACT_TYPES.includes(mime))
    return { ...EMPTY, ok: false, note: 'Automatycznie czytamy PDF i zdjęcia (JPG, PNG). Wybierz osobę ręcznie.' }
  const isPdf = mime === 'application/pdf'
  let data: Uint8Array
  let cut: ({ bytes: Uint8Array } & PagesRead) | null = null
  try {
    if (isPdf) cut = await limitPdfPages(bytes, MAX_PDF_PAGES)
    data = cut?.bytes ?? bytes
  } catch {
    return { ...EMPTY, ok: false, note: 'Nie udało się otworzyć pliku PDF' }
  }
  for (const model of MODELS) {
    try {
      await assertAiBudget(opts.companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(45_000),
        maxOutputTokens: 1_500,
        messages: [
          {
            role: 'user',
            content: [
              isPdf
                ? { type: 'file', data, mediaType: 'application/pdf' }
                : { type: 'image', image: data, mediaType: mime },
              { type: 'text', text: PROMPT(opts.company) + pagesPrompt(cut) },
            ],
          },
        ],
      })
      await recordAiTokens({ companyId: opts.companyId, source: 'hr-contracts', model: String(model), usage })
      const m = text.match(/\{[\s\S]*\}/)
      const reading = m ? toHrReading(JSON.parse(m[0])) : null
      if (reading) return { ...reading, note: withPagesNote(cut, reading.note) ?? '' }
    } catch (e) {
      console.error('[hr-contract-ai]', model, e instanceof Error ? e.message : e)
    }
  }
  return { ...EMPTY, ok: false, note: 'Nie udało się odczytać dokumentu. Wybierz osobę i rodzaj ręcznie.' }
}

export type HrDocReading = HrContractReading

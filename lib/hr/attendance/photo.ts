import { z } from 'zod'
import { assertAiBudget } from '@/lib/ai/budget'
import { generateText } from '@/lib/ai/private'
import { recordAiTokens } from '@/lib/billing/usage'
import { matchWorker, exactTotal, type MonthRow, type WorkerLite } from './rows'
import { monthRowSchema } from './rows-schema'
import { daysInMonth, parsePeriod } from './calendar'
import { AI_MODELS } from '@/lib/ai/models'

/**
 * Odczyt listy obecności ze zdjęcia lub PDF (często pisanej ręcznie): kto, które dni i ile godzin.
 * Wynik to wiersze miesiąca w trybie „exact” (dzień po dniu), które użytkownik poprawia przed wydrukiem.
 */

export const ATTENDANCE_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
export const ATTENDANCE_FILE_MAX = 4 * 1024 * 1024

const MODELS = [process.env.ATTENDANCE_AI_MODEL, process.env.DOCUMENT_AI_MODEL, AI_MODELS.smart, AI_MODELS.fast].filter(
  (m, i, a): m is string => !!m && a.indexOf(m) === i,
)

const hhmm = z
  .string()
  .nullish()
  .transform(v => {
    const m = /^(\d{1,2})[:.](\d{2})$/.exec((v ?? '').trim())
    return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null
  })

const AiDay = z.object({
  day: z.coerce.number().int(),
  hours: z.coerce.number().nullish().catch(null),
  from: hhmm.catch(null),
  to: hhmm.catch(null),
})
const AiPerson = z.object({
  id: z.string().nullish().catch(null),
  name: z.string().nullish().catch(null),
  days: z.array(AiDay.nullable().catch(null)).catch([]),
  total_hours: z.coerce.number().nullish().catch(null),
})
const AiOut = z.object({
  period: z.string().nullish().catch(null),
  people: z.array(AiPerson).catch([]),
})

const PROMPT = (
  period: string,
  list: string,
) => `Jesteś specjalistką kadr. Na obrazie / w PDF jest lista obecności (ewidencja godzin) zleceniobiorców za miesiąc ${period} – może być pisana ręcznie, w tabeli albo jako zeszyt.
Odczytaj dla KAŻDEJ osoby z dokumentu dni miesiąca, w które pracowała, i liczbę godzin w tym dniu. Jeśli są godziny od–do, podaj je (format HH:MM), a "hours" policz z nich.
Dopasuj osoby do kartoteki (po nazwisku, z uwzględnieniem literówek i odmiany) i wpisz "id" z kartoteki; gdy osoby nie ma w kartotece, "id": null.

Kartoteka:
${list}

Odpowiedz WYŁĄCZNIE jednym obiektem JSON (bez komentarzy, bez \`\`\`):
{"period":"YYYY-MM jeśli widać miesiąc na dokumencie, inaczej null","people":[{"id":"...","name":"Nazwisko Imię jak w dokumencie","days":[{"day":1,"hours":8,"from":"07:00","to":"15:00"}],"total_hours":160}]}
- "days": tylko dni z pracą (pomiń puste, kreski, „x”, urlopy, L4, dni wolne),
- "total_hours": suma z dokumentu, jeśli jest wpisana, inaczej null,
- nie zgaduj: nieczytelny dzień pomiń.`

export interface PhotoParseResult {
  rows: MonthRow[]
  unmatched: string[]
  /** Osoby, u których suma z dokumentu różni się od sumy odczytanych dni. */
  mismatched: string[]
  docPeriod: string | null
  ok: boolean
  note: string
}

export async function readAttendanceFile(opts: {
  bytes: Uint8Array
  mime: string
  period: string
  workers: WorkerLite[]
  companyId: string
}): Promise<PhotoParseResult> {
  const empty = { rows: [], unmatched: [], mismatched: [], docPeriod: null }
  const p = parsePeriod(opts.period)
  if (!p) return { ...empty, ok: false, note: 'Nieprawidłowy miesiąc' }
  const maxDay = daysInMonth(p.year, p.month)
  const isPdf = opts.mime === 'application/pdf'
  const list = opts.workers.map(w => `${w.id} – ${w.last_name} ${w.first_name}`).join('\n')
  for (const model of MODELS) {
    try {
      await assertAiBudget(opts.companyId)
      const { text, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(50_000),
        maxOutputTokens: 8_000,
        messages: [
          {
            role: 'user',
            content: [
              isPdf
                ? { type: 'file', data: opts.bytes, mediaType: 'application/pdf' }
                : { type: 'image', image: opts.bytes, mediaType: opts.mime },
              { type: 'text', text: PROMPT(opts.period, list) },
            ],
          },
        ],
      })
      await recordAiTokens({ companyId: opts.companyId, source: 'hr-attendance-photo', model: String(model), usage })
      const m = text.match(/\{[\s\S]*\}/)
      const parsed = m ? AiOut.safeParse(JSON.parse(m[0])) : null
      if (!parsed?.success) continue
      return { ...toRows(parsed.data, opts.workers, maxDay), ok: true, note: '' }
    } catch (e) {
      console.error('[attendance-photo]', model, e instanceof Error ? e.message : e)
    }
  }
  return {
    ...empty,
    ok: false,
    note: 'Nie udało się odczytać listy. Zrób wyraźniejsze zdjęcie albo wpisz godziny ręcznie.',
  }
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/** Zamienia odpowiedź AI na wiersze miesiąca (eksport do testów). */
export function toRows(out: z.infer<typeof AiOut>, workers: WorkerLite[], maxDay: number) {
  const ids = new Set(workers.map(w => w.id))
  const rows: MonthRow[] = []
  const unmatched: string[] = []
  const mismatched: string[] = []
  for (const person of out.people) {
    const w =
      (person.id && ids.has(person.id) ? workers.find(x => x.id === person.id) : null) ??
      (person.name ? matchWorker(person.name, workers) : null)
    if (!w) {
      if (person.name) unmatched.push(person.name)
      continue
    }
    const days = new Map<number, { day: number; hours: number; from: string | null; to: string | null }>()
    for (const d of person.days) {
      if (!d || d.day < 1 || d.day > maxDay) continue
      let hours = Number(d.hours) || 0
      if (!hours && d.from && d.to) {
        let diff = minutes(d.to) - minutes(d.from)
        if (diff < 0) diff += 24 * 60
        hours = diff / 60
      }
      hours = Math.round(Math.min(24, Math.max(0, hours)) * 4) / 4
      if (hours > 0) days.set(d.day, { day: d.day, hours, from: d.from, to: d.to })
    }
    const list = [...days.values()].sort((a, b) => a.day - b.day)
    const total = exactTotal(list)
    if (person.total_hours != null && Math.abs(Number(person.total_hours) - total) >= 0.25)
      mismatched.push(`${w.last_name} ${w.first_name} (na liście ${person.total_hours} h, w dniach ${total} h)`)
    const r = monthRowSchema.safeParse({ worker_id: w.id, hours: total, mode: 'exact', absences: '', days: list })
    if (!r.success) continue
    const existing = rows.findIndex(x => x.worker_id === w.id)
    if (existing >= 0) rows[existing] = r.data
    else rows.push(r.data)
  }
  return { rows, unmatched, mismatched, docPeriod: out.period && /^\d{4}-\d{2}$/.test(out.period) ? out.period : null }
}

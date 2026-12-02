import { z } from 'zod'

const hhmmRe = /^\d{1,2}:\d{2}$/

/** Jeden dzień z wgranej listy obecności (zdjęcie / PDF): dokładne godziny zamiast rozkładu. */
export const exactDaySchema = z.object({
  day: z.coerce.number().int().min(1).max(31),
  hours: z.coerce.number().min(0).max(24),
  from: z.string().regex(hhmmRe).nullish(),
  to: z.string().regex(hhmmRe).nullish(),
})
export type ExactDay = z.infer<typeof exactDaySchema>

/** Jeden wiersz zestawienia miesiąca (osoba + godziny), zapisywany w attendance_months.rows. */
export const monthRowSchema = z.object({
  worker_id: z.string().uuid(),
  hours: z.coerce.number().min(0).max(744),
  /** „exact” – dzień po dniu z wgranej listy obecności (pole `days`). */
  mode: z.enum(['full', 'even', 'random', 'exact']).default('random'),
  absences: z.string().max(300).default(''),
  start_time: z.string().regex(/^\d{1,2}:\d{2}$/).default('08:00'),
  max_daily: z.coerce.number().min(1).max(24).default(8),
  /** Kwota brutto za miesiąc – tylko umowa o dzieło (tam nie ma godzin). */
  amount: z.coerce.number().min(0).max(1_000_000).optional(),
  /** Godziny dzień po dniu, odczytane ze zdjęcia lub PDF listy obecności (tryb „exact”). */
  days: z.array(exactDaySchema).max(31).optional(),
})

/** Suma godzin z dni odczytanych z listy. */
export const exactTotal = (days: ExactDay[] | undefined) =>
  Math.round((days ?? []).reduce((s, d) => s + (Number(d.hours) || 0), 0) * 100) / 100
export type MonthRow = z.infer<typeof monthRowSchema>

export interface WorkerLite {
  id: string
  first_name: string
  last_name: string
  default_hours?: number | null
}

export const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Szuka osoby po nazwisku (i imieniu, gdy nazwisko się powtarza). */
export function matchWorker(text: string, workers: WorkerLite[]): WorkerLite | null {
  const t = ` ${norm(text)} `
  const byLast = workers.filter(w => norm(w.last_name) && t.includes(` ${norm(w.last_name)} `))
  if (byLast.length === 1) return byLast[0]
  if (byLast.length > 1) return byLast.find(w => t.includes(` ${norm(w.first_name)} `)) ?? null
  // literówki w dyktowaniu: pierwsze 5 liter nazwiska
  const loose = workers.filter(w => {
    const ln = norm(w.last_name)
    return ln.length >= 5 && t.split(' ').some(word => word.length >= 5 && word.slice(0, 5) === ln.slice(0, 5))
  })
  return loose.length === 1 ? loose[0] : null
}

/**
 * Prosty odczyt bez AI: każda linia (lub fragment po przecinku/średniku z nazwiskiem) to
 * „Nazwisko [Imię] godziny [od DD] [urlop 5-9] [równo]”.
 */
export function parseSimple(text: string, workers: WorkerLite[]): { rows: Partial<MonthRow>[]; unmatched: string[] } {
  const rows: Partial<MonthRow>[] = []
  const unmatched: string[] = []
  for (const raw of text.split(/\n+/)) {
    const line = raw.trim()
    if (!line) continue
    const w = matchWorker(line, workers)
    if (!w) {
      unmatched.push(line)
      continue
    }
    const hm = /(\d+(?:[.,]\d+)?)\s*(?:h|godz\w*)?/i.exec(line.replace(/\d{1,2}\s*[-–]\s*\d{1,2}/g, ' '))
    const hours = hm ? Number(hm[1].replace(',', '.')) : (w.default_hours ?? 0)
    const abs: string[] = []
    const re = /(urlop\w*|wolne|wolny|chor\w*|l4|nieobec\w*)\s*:?\s*((?:\d{1,2}(?:\s*[-–]\s*\d{1,2})?\s*(?:,|i)?\s*)+)/gi
    let m: RegExpExecArray | null
    while ((m = re.exec(line))) {
      for (const r of m[2].split(/,|\bi\b/)) if (r.trim()) abs.push(`${r.trim().replace(/\s+/g, '')} ${m[1].toLowerCase()}`)
    }
    rows.push({
      worker_id: w.id,
      hours,
      mode: /r[oó]wno|po\s*\d+\s*h?\s*dziennie/i.test(line) ? 'even' : /po\s*8|pe[lł]ne\s*dni/i.test(line) ? 'full' : 'random',
      absences: abs.join(', '),
    })
  }
  return { rows, unmatched }
}

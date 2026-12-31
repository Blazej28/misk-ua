/**
 * Schemat zod wierszy listy obecności. Osobny plik, bo biblioteka zod jest potrzebna tylko na serwerze,
 * a moduł obok importują ekrany w przeglądarce (tam tylko typy: `import type`).
 */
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
  start_time: z
    .string()
    .regex(/^\d{1,2}:\d{2}$/)
    .default('08:00'),
  max_daily: z.coerce.number().min(1).max(24).default(8),
  /** Kwota brutto za miesiąc – tylko umowa o dzieło (tam nie ma godzin). */
  amount: z.coerce.number().min(0).max(1_000_000).optional(),
  /** Godziny dzień po dniu, odczytane ze zdjęcia lub PDF listy obecności (tryb „exact”). */
  days: z.array(exactDaySchema).max(31).optional(),
})
export type MonthRow = z.infer<typeof monthRowSchema>

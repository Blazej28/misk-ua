/**
 * Schemat zod list godzin. Osobny plik, bo biblioteka zod jest potrzebna tylko na serwerze,
 * a moduł obok importują ekrany w przeglądarce (tam tylko typy: `import type`).
 */
import { z } from 'zod'
import { periodRe } from './core'

export const timesheetRowSchema = z.object({
  worker_id: z.string().uuid(),
  /** Godziny dzień po dniu: indeks 0 = 1. dzień miesiąca. */
  hours: z.array(z.coerce.number().min(0).max(24)).max(31),
})
export type TimesheetRow = z.infer<typeof timesheetRowSchema>

export const saveSchema = z.object({
  company_id: z.string().min(1),
  group_id: z.string().uuid(),
  period: z.string().regex(periodRe),
  rows: z.array(timesheetRowSchema).max(300),
  note: z.string().max(1000).nullable().optional(),
})

export const groupSchema = z.object({
  company_id: z.string().min(1),
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  leader_user_ids: z.array(z.string().min(1)).max(20),
  worker_ids: z.array(z.string().uuid()).max(300),
  active: z.boolean().default(true),
})

export const actionSchema = z.object({
  action: z.enum(['submit', 'withdraw', 'accept', 'return']),
  confirm: z.boolean().optional(),
  name: z.string().trim().max(120).optional(),
  note: z.string().trim().max(1000).optional(),
})

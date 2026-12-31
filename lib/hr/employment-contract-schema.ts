/**
 * Schemat zod umowy o pracę. Osobny plik, bo biblioteka zod jest potrzebna tylko na serwerze,
 * a moduł obok importują ekrany w przeglądarce (tam tylko typy: `import type`).
 */
import { z } from 'zod'
import { workTimeFraction } from '@/lib/hr/employment-contract'

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Nieprawidłowa data')
const optDate = date
  .nullable()
  .optional()
  .or(z.literal('').transform(() => null))

export const employmentContractSchema = z.object({
  company_id: z.string().min(1),
  employee_id: z.string().uuid('Wybierz pracownika'),
  contract_number: z.string().trim().min(1, 'Wpisz numer umowy').max(60),
  employment_kind: z.enum(['trial', 'fixed', 'indefinite']),
  contract_date: date,
  sign_place: z.string().trim().max(100).default(''),
  start_date: date,
  end_date: optDate,
  position: z.string().trim().min(1, 'Wpisz stanowisko').max(150),
  work_location: z.string().trim().max(300).default(''),
  work_time: z
    .string()
    .trim()
    .refine(v => workTimeFraction(v) !== null, 'Wymiar etatu wpisz jak ułamek, np. 1/1 albo 1/2'),
  salary_type: z.enum(['monthly', 'hourly']),
  salary_gross: z.coerce.number().positive('Wpisz wynagrodzenie brutto').max(1_000_000),
  other_pay: z.string().trim().max(500).default(''),
  payment_method: z.enum(['cash', 'transfer']).default('transfer'),
  representative: z.string().trim().max(150).default(''),
  notes: z.string().trim().max(1000).default(''),
})

export type EmploymentContractInput = z.infer<typeof employmentContractSchema>

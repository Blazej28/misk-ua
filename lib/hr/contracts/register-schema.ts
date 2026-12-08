import { z } from 'zod'

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable()
  .optional()
  .or(z.literal('').transform(() => null))
const text = (max: number) => z.string().trim().max(max).optional()
const amount = z.coerce.number().min(0).max(10_000_000).nullable().optional()

/** Dane umowy / aneksu przyjmowane z panelu (to samo co ContractParams). */
export const paramsSchema = z
  .object({
    number: text(60),
    contract_date: date,
    place: text(100),
    representative: text(150),
    start: date,
    end: date,
    indefinite: z.boolean().optional(),
    employment_kind: z.enum(['trial', 'fixed', 'indefinite']).optional(),
    position: text(150),
    work_time: text(80),
    workplace: text(300),
    salary: amount,
    hourly_rate: amount,
    minimum_rate: z.boolean().optional(),
    subject: text(1500),
    payment: z.enum(['cash', 'transfer']).optional(),
    payment_days: z.coerce.number().int().min(0).max(90).optional(),
    pesel: text(20),
    address: text(300),
    effective: date,
  })
  .strip()

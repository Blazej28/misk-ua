import { CONTRACT_TYPES } from '@/lib/hr/contract-types'
import { z } from 'zod'

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable()
  .optional()
  .or(z.literal('').transform(() => null))
const text = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .optional()
    .transform(v => (v ?? '').trim() || null)

export const workerSchema = z.object({
  first_name: z.string().trim().min(1).max(100),
  last_name: z.string().trim().min(1).max(100),
  pesel: z
    .string()
    .trim()
    .regex(/^\d{11}$/, 'PESEL ma 11 cyfr')
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  birth_date: date,
  birth_place: text(100),
  father_name: text(100),
  mother_name: text(100),
  address: text(300),
  /** Numer telefonu (WhatsApp) – podpowiada się w „Pracownicy na budowach” */
  phone: text(30),
  position: text(100),
  contract_type: z.enum(CONTRACT_TYPES).default('civil_law'),
  contract_number: text(100),
  contract_date: date,
  contract_start: date,
  contract_end: date,
  hourly_rate: z.coerce.number().min(0).max(10000).default(31.4),
  pit2: z.boolean().default(true),
  sickness_insurance: z.boolean().default(false),
  student: z.boolean().default(false),
  default_hours: z.coerce.number().min(0).max(744).nullable().optional(),
  active: z.boolean().default(true),
  notes: text(1000),
  medical_exam_date: date,
  medical_exam_valid_until: date,
  citizenship: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  stay_basis: text(40),
  stay_valid_until: date,
  work_basis: text(40),
  work_valid_until: date,
})
export type WorkerInput = z.infer<typeof workerSchema>

/** Data urodzenia z numeru PESEL (gdy nie podano jej osobno). */
export function birthDateFromPesel(pesel: string | null | undefined): string | null {
  if (!pesel || !/^\d{11}$/.test(pesel)) return null
  const yy = Number(pesel.slice(0, 2))
  let mm = Number(pesel.slice(2, 4))
  const dd = Number(pesel.slice(4, 6))
  let century = 1900
  if (mm > 80) {
    century = 1800
    mm -= 80
  } else if (mm > 60) {
    century = 2200
    mm -= 60
  } else if (mm > 40) {
    century = 2100
    mm -= 40
  } else if (mm > 20) {
    century = 2000
    mm -= 20
  }
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null
  return `${century + yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
}

export const WORKER_COLUMNS =
  'id, company_id, first_name, last_name, pesel, birth_date, birth_place, father_name, mother_name, address, phone, position, contract_type, contract_number, contract_date, contract_start, contract_end, hourly_rate, pit2, sickness_insurance, student, default_hours, active, notes, medical_exam_date, medical_exam_valid_until, contract_sign_status, contract_sign_since, citizenship, stay_basis, stay_valid_until, work_basis, work_valid_until'

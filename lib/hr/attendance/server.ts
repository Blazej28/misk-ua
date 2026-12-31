import { CONTRACT_TYPES } from '@/lib/hr/contract-types'
import { z } from 'zod'
import { minHourlyRate } from '@/lib/hr/attendance/bill'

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
  hourly_rate: z.coerce
    .number()
    .min(0)
    .max(10000)
    .default(() => minHourlyRate()),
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
  zus_pension_right: z
    .enum(['1', '2'])
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  zus_disability: z
    .enum(['1', '2', '3'])
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  fp_relief: z
    .enum(['unemployed_50', 'after_parental', 'under_30'])
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  fp_relief_until: date,
  other_title: z.boolean().default(false),
  id_doc_type: z
    .enum(['1', '2'])
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  id_doc_number: text(20),
  nip: text(20),
  bank_account: text(40),
})
export type WorkerInput = z.infer<typeof workerSchema>

export { birthDateFromPesel } from '@/lib/hr/pesel'

export const WORKER_COLUMNS =
  'id, company_id, first_name, last_name, pesel, birth_date, birth_place, father_name, mother_name, address, phone, position, contract_type, contract_number, contract_date, contract_start, contract_end, hourly_rate, pit2, sickness_insurance, student, default_hours, active, notes, medical_exam_date, medical_exam_valid_until, contract_sign_status, contract_sign_since, citizenship, stay_basis, stay_valid_until, work_basis, work_valid_until, archived_at, zus_pension_right, zus_disability, fp_relief, fp_relief_until, other_title, id_doc_type, id_doc_number, nip, bank_account'

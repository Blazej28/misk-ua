import type { MonthRow } from './rows'
import type { ContractType } from '@/lib/hr/contract-types'

export interface Worker {
  id: string
  company_id: string
  first_name: string
  last_name: string
  pesel: string | null
  /** NIP działalności i konto do wypłat (migracja 281) – do kontroli „ta sama osoba na fakturach” */
  nip?: string | null
  bank_account?: string | null
  birth_date: string | null
  birth_place: string | null
  father_name: string | null
  mother_name: string | null
  address: string | null
  /** Telefon (WhatsApp); kolumna z migracji 100 */
  phone?: string | null
  position: string | null
  contract_type: ContractType
  contract_number: string | null
  contract_date: string | null
  contract_start: string | null
  contract_end: string | null
  hourly_rate: number
  pit2: boolean
  sickness_insurance: boolean
  student: boolean
  default_hours: number | null
  active: boolean
  notes: string | null
  medical_exam_date: string | null
  medical_exam_valid_until: string | null
  contract_sign_status?: 'to_sign' | 'signed' | 'scanned' | null
  contract_sign_since?: string | null
  /** Legalizacja cudzoziemca (kod państwa, klucze z lib/hr/legalization/data.ts). */
  citizenship?: string | null
  stay_basis?: string | null
  stay_valid_until?: string | null
  work_basis?: string | null
  work_valid_until?: string | null
  /** Dane do ZUS (migracja 145) */
  zus_pension_right?: string | null
  zus_disability?: string | null
  fp_relief?: string | null
  fp_relief_until?: string | null
  other_title?: boolean | null
  id_doc_type?: string | null
  id_doc_number?: string | null
  /** Osoba „usunięta”, która miała dokumenty: zostaje w archiwum (dokumentacja 10 lat). */
  archived_at?: string | null
}

export interface AttendanceMonth {
  id: string
  company_id: string
  period: string
  issue_date: string | null
  place: string | null
  employer_name: string | null
  employer_address: string | null
  first_number: number
  rows: MonthRow[]
  source_text: string | null
}

export interface MonthResponse {
  month: AttendanceMonth | null
  workers: Worker[]
  defaults: {
    place: string
    employer_name: string
    employer_address: string
    previous_rows: MonthRow[]
    previous_period: string | null
  }
}

/** Numer rachunku jak w programie kadrowym: kolejny/MM/RRRR (miesiąc i rok daty wystawienia). */
export function billNumber(n: number, issueDate: string) {
  const [y, m] = issueDate.split('-')
  return `${n}/${m}/${y}`
}

export const fullName = (w: Pick<Worker, 'first_name' | 'last_name'>) => `${w.first_name} ${w.last_name}`

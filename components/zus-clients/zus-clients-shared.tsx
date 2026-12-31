'use client'

import { type PelStatus, type ZusMonthState } from '@/lib/zus/status'

export interface Balance {
  id: string
  as_of: string
  arrears: number
  overpayment: number
  source: 'manual' | 'file'
  file_name: string | null
  note: string | null
}
export interface Row {
  id: string
  name: string
  nip: string | null
  tax_form: string
  due_day: 15 | 20
  due_date: string
  amount: number
  paid: number
  declared_at: string | null
  kedu_generated_at: string | null
  kedu_possible: boolean
  state: ZusMonthState
  pel_status: PelStatus | null
  pel_person: string | null
  pel_date: string | null
  balance: Balance | null
  registrations_pending?: number
  mzp_to_verify?: boolean
}
export type Filter = 'all' | 'arrears' | 'to_declare' | 'overdue' | 'no_pel' | 'registrations' | 'mzp'

export const STATE_CLS: Record<ZusMonthState, string> = {
  none: 'bg-muted text-muted-foreground',
  to_declare: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200',
  to_client: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200',
  waiting: 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200',
  client_paid: 'bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-200',
  overdue: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200',
  paid: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200',
}
export const PEL_NONE = '__none__'
export const fmtDate = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '')

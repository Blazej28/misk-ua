import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  PAYROLL_BOOKABLE_STATUSES,
  PAYROLL_STATUS_LABELS,
  PAYROLL_VIEW_HIDDEN_STATUSES,
  payrollViewEntry,
  payrollViewTotals,
  type PayrollViewEntryRow,
} from '@/lib/hr/payroll-view'
import { accountingScope } from '@/lib/tax-forms'
import { getCompanyScopeOn } from '@/lib/modules/server'
import { rowsIn } from '@/lib/supabase/fetch-all'

/** „Listy płac od kadr” – odczyt list płac (GET /api/hr/payroll-view) i „Zaksięguj” (POST /api/ksiegowosc/listy-plac). */

export const NO_ACCESS =
  'Nie masz dostępu do list płac tej firmy. Właściciel ustawia go w Dostępach firmy → „Kadry i księgowość”.'

type ListRow = {
  id: string
  name: string
  pay_period_start: string
  pay_period_end: string
  payment_date: string | null
  status: string
}

export async function loadLists(companyId: string, listId?: string) {
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('payroll_lists')
    .select('id, name, pay_period_start, pay_period_end, payment_date, status')
    .eq('company_id', companyId)
    .not('status', 'in', `(${PAYROLL_VIEW_HIDDEN_STATUSES.join(',')})`)
    .order('pay_period_start', { ascending: false })
    .limit(36)
  if (listId) q = q.eq('id', listId)
  const { data: lists, error } = await q
  if (error) throw new Error(error.message)
  const ids = ((lists ?? []) as ListRow[]).map(l => l.id)
  if (!ids.length) return []
  const { data: rows, error: e2 } = await rowsIn(ids, part =>
    supabase
      .from('payroll_entries')
      .select(
        'payroll_list_id, employee_id, contract_type, gross_salary, bonuses, other_earnings, zus_employee, zus_employer, zus_ppk, health_insurance, pit_tax, net_salary',
      )
      .eq('company_id', companyId)
      .in('payroll_list_id', part)
      .neq('status', 'rejected'),
  )
  if (e2) throw new Error(e2.message)
  const entryRows = (rows ?? []) as PayrollViewEntryRow[]
  const empIds = [...new Set(entryRows.map(r => r.employee_id))]
  const names = new Map<string, string>()
  if (empIds.length) {
    const { data: emps } = await rowsIn(empIds, part =>
      supabase.from('employees').select('id, first_name, last_name').eq('company_id', companyId).in('id', part),
    )
    for (const e of emps ?? []) names.set(e.id as string, `${e.first_name ?? ''} ${e.last_name ?? ''}`.trim())
  }
  return ((lists ?? []) as ListRow[]).map(l => {
    const entries = entryRows
      .filter(r => r.payroll_list_id === l.id)
      .map(r => payrollViewEntry(r, names))
      .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
    return {
      id: l.id,
      name: l.name,
      period_start: l.pay_period_start,
      period_end: l.pay_period_end,
      payment_date: l.payment_date,
      status: l.status,
      status_label: PAYROLL_STATUS_LABELS[l.status] ?? l.status,
      bookable: PAYROLL_BOOKABLE_STATUSES.includes(l.status) && entries.length > 0,
      entries,
      totals: payrollViewTotals(entries),
    }
  })
}

/** Pełna księgowość (dziennik) czy KPiR / ryczałt – wg formy firmy i działów włączonych ręcznie. */
export async function keepsFullBooks(companyId: string): Promise<boolean> {
  const { data } = await createServiceRoleClient()
    .from('companies')
    .select('legal_form, tax_form, accounting_records, vat_payer')
    .eq('id', companyId)
    .maybeSingle()
  return accountingScope(data, await getCompanyScopeOn(companyId)).pelna
}

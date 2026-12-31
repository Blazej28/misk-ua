import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { round2 } from '@/lib/utils'

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)

/**
 * Zasiłki z ubezpieczenia społecznego wypłacone na listach płac: id listy → kwota. Firma wypłaca je w imieniu ZUS
 * i potrąca ze składek, więc są w sumie listy, ale nie są kosztem firmy.
 */
export async function zusBenefitsByList(listIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (!listIds.length) return out
  const supabase = createServiceRoleClient()
  const { data, error } = await rowsIn(listIds, part =>
    supabase
      .from('payroll_entries')
      .select('payroll_list_id, benefits:details->zusBenefits')
      .in('payroll_list_id', part)
      .not('details->zusBenefits', 'is', null),
  )
  // Baza bez kolumny details: listy nie mają zapisanych zasiłków
  if (error) {
    if (/details/.test(error.message)) return out
    throw new Error(error.message)
  }
  for (const e of (data ?? []) as { payroll_list_id: string; benefits: unknown }[])
    out.set(e.payroll_list_id, round2((out.get(e.payroll_list_id) ?? 0) + num(e.benefits)))
  return out
}

export interface PayrollCostRow {
  id: string
  name: string | null
  date: string
  /** miesiąc, za który jest lista */
  period: string
  amount: number
  zusBenefits: number
}

/** Koszt list płac firmy wg daty wypłaty: brutto bez zasiłków z ZUS + składki pracodawcy. */
export async function loadPayrollCosts(companyId: string, from: string, to: string): Promise<PayrollCostRow[]> {
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('payroll_lists')
      .select('id, name, payment_date, pay_period_end, status, total_gross, total_company_contributions')
      .eq('company_id', companyId)
      .neq('status', 'draft'),
  )
  if (error) throw new Error(error.message)
  const lists = (data ?? [])
    .map(p => ({ ...p, date: String(p.payment_date || p.pay_period_end || '').slice(0, 10) }))
    .filter(p => p.date >= from && p.date <= to)
  const benefits = await zusBenefitsByList(lists.map(p => String(p.id)))
  return lists.map(p => {
    const zus = benefits.get(String(p.id)) ?? 0
    return {
      id: String(p.id),
      name: p.name,
      date: p.date,
      period: String(p.pay_period_end || p.date).slice(0, 7),
      amount: round2(num(p.total_gross) - zus + num(p.total_company_contributions)),
      zusBenefits: zus,
    }
  })
}

import { assertRead } from '@/lib/db-missing'
import type { SupabaseClient } from '@supabase/supabase-js'
import { clipToMonth } from '@/lib/hr/sickness'
import { EMPLOYEE_TITLE, type RsaEntry } from './kedu'
import { round2 } from '@/lib/utils'

/**
 * Świadczenia i przerwy pracowników do raportu RSA za miesiąc (z Kadry → Nieobecności):
 *  - wypłacane przez płatnika (wynagrodzenie chorobowe 331, zasiłki, gdy płatnik je wypłaca) – w miesiącu wypłaty, z dniami i kwotą,
 *  - zasiłki wypłacane przez ZUS i przerwy (urlop bezpłatny, nieobecność nieusprawiedliwiona) – w miesiącu, którego dotyczą, bez kwoty.
 * Do RCA: wynagrodzenie chorobowe wypłacone w miesiącu wchodzi do podstawy zdrowotnej.
 */

export interface SickPayRow {
  pesel: string
  lastName: string
  firstName: string
  amount: number
}

export interface SicknessMonth {
  entries: RsaEntry[]
  /** wynagrodzenie chorobowe wypłacone w miesiącu – do podstawy zdrowotnej w RCA */
  sickPay: SickPayRow[]
  /** zasiłki wypłacone przez płatnika (DRA blok V) */
  benefits: { sickness: number; accident: number }
}

export async function collectSickness(
  supabase: SupabaseClient,
  companyId: string,
  month: string,
): Promise<SicknessMonth> {
  const empty: SicknessMonth = { entries: [], sickPay: [], benefits: { sickness: 0, accident: 0 } }
  const [y, m] = month.split('-').map(Number)
  const start = `${month}-01`
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
  const [paid, periods] = await Promise.all([
    supabase
      .from('absences')
      .select('employee_id, rsa_code, start_date, end_date, days_count, amount, paid_by, paid_on, status')
      .eq('company_id', companyId)
      .eq('paid_by', 'payer')
      .gte('paid_on', start)
      .lt('paid_on', next),
    supabase
      .from('absences')
      .select('employee_id, rsa_code, start_date, end_date, days_count, amount, paid_by, paid_on, status')
      .eq('company_id', companyId)
      .not('rsa_code', 'is', null)
      .or('paid_by.is.null,paid_by.eq.zus')
      .lt('start_date', next)
      .gte('end_date', start),
  ])
  assertRead('zwolnienia i przerwy', paid, periods)
  if (paid.error && periods.error) return empty
  type Row = {
    employee_id: string
    rsa_code: string | null
    start_date: string
    end_date: string
    days_count: number | null
    amount: number | null
    paid_by: string | null
    status: string | null
  }
  const live = (r: Row) => !!r.rsa_code && r.status !== 'rejected' && r.status !== 'cancelled'
  const paidRows = ((paid.data ?? []) as Row[]).filter(live)
  const zusRows = ((periods.data ?? []) as Row[]).filter(live)
  const ids = [...new Set([...paidRows, ...zusRows].map(r => String(r.employee_id)))]
  if (!ids.length) return empty
  const empsRes = await supabase.from('employees').select('id, first_name, last_name, pesel').in('id', ids)
  assertRead('pracownicy', empsRes)
  const emps = empsRes.data
  const by = new Map(
    (emps ?? []).map(e => [
      String(e.id),
      e as { first_name: string | null; last_name: string | null; pesel: string | null },
    ]),
  )
  const person = (id: string) => {
    const e = by.get(id)
    return {
      lastName: e?.last_name ?? '',
      firstName: e?.first_name ?? '',
      pesel: e?.pesel ?? '',
      titleCode: EMPLOYEE_TITLE,
    }
  }

  const entries: RsaEntry[] = []
  const sick = new Map<string, SickPayRow>()
  const benefits = { sickness: 0, accident: 0 }
  for (const r of paidRows) {
    const p = person(String(r.employee_id))
    const amount = round2(Number(r.amount ?? 0))
    entries.push({
      ...p,
      code: r.rsa_code!,
      from: r.start_date,
      to: r.end_date,
      days: Number(r.days_count ?? 0) || undefined,
      amount,
    })
    if (r.rsa_code === '331') {
      const cur = sick.get(String(r.employee_id)) ?? {
        pesel: p.pesel,
        lastName: p.lastName,
        firstName: p.firstName,
        amount: 0,
      }
      cur.amount = round2(cur.amount + amount)
      sick.set(String(r.employee_id), cur)
    }
    // zasiłki z ubezpieczenia chorobowego: chorobowy, macierzyński (macierzyński, rodzicielski, ojcowski), opiekuńczy
    if (['311', '312', '313', '319', '327'].includes(r.rsa_code!))
      benefits.sickness = round2(benefits.sickness + amount)
    if (r.rsa_code === '314') benefits.accident = round2(benefits.accident + amount)
  }
  for (const r of zusRows) {
    const c = clipToMonth(r.start_date, r.end_date, month)
    if (!c) continue
    entries.push({ ...person(String(r.employee_id)), code: r.rsa_code!, from: c.from, to: c.to })
  }
  entries.sort((a, b) => a.lastName.localeCompare(b.lastName, 'pl') || a.from.localeCompare(b.from))
  return { entries, sickPay: [...sick.values()], benefits }
}

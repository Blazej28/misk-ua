import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Deklaracje i informacje płatnika za rok z list płac (Kadry → Płace):
 * - PIT-11 dla każdej osoby: przychody, koszty, zaliczki, składki (umowa o pracę oraz zlecenia / dzieło),
 * - PIT-4R: zaliczki pobrane w poszczególnych miesiącach (wg daty wypłaty),
 * - PIT-8AR: podatek zryczałtowany od umów zlecenia / o dzieło do 200 zł,
 * - zestawienie składek ZUS (pracownik, pracodawca, zdrowotna, PPK) do kontroli DRA.
 * Terminy: PIT-4R, PIT-8AR i PIT-11 do urzędu do 31 stycznia, PIT-11 pracownikowi do końca lutego.
 */

export interface PersonInfo {
  employee_id: string
  name: string
  pesel: string | null
  birth_date: string | null
  address: string
}

export interface Pit11 {
  person: PersonInfo
  employment: { revenue: number; costs: number; income: number; advance: number; social: number; health: number }
  civil: { revenue: number; costs: number; income: number; advance: number; social: number; health: number }
  /** umowy do 200 zł opodatkowane ryczałtem (nie trafiają do PIT-11) */
  flat: { revenue: number; tax: number }
  months: number[]
}

export interface PayerYear {
  year: number
  pit11: Pit11[]
  pit4r: { month: number; employment: number; civil: number; total: number }[]
  pit8ar: { month: number; revenue: number; tax: number }[]
  zus: { month: number; employee: number; employer: number; health: number; ppk: number; total: number }[]
  warnings: string[]
}

const r2 = (n: number) => Math.round(n * 100) / 100
const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const emptyPart = () => ({ revenue: 0, costs: 0, income: 0, advance: 0, social: 0, health: 0 })

export async function buildPayerYear(companyId: string, year: number): Promise<PayerYear> {
  const supabase = createServiceRoleClient()
  const warnings: string[] = []
  const { data: lists } = await supabase
    .from('payroll_lists')
    .select('id, payment_date, pay_period_end, status')
    .eq('company_id', companyId)
    .neq('status', 'draft')
  const inYear = (lists ?? []).filter(l => String(l.payment_date || l.pay_period_end || '').startsWith(`${year}-`))
  const listMonth = new Map(inYear.map(l => [l.id, Number(String(l.payment_date || l.pay_period_end).slice(5, 7))]))
  const ids = [...listMonth.keys()]
  const { data: entries } = ids.length
    ? await supabase
        .from('payroll_entries')
        .select('payroll_list_id, employee_id, contract_type, gross_salary, bonuses, other_earnings, zus_employee, zus_employer, zus_ppk, pit_tax, health_insurance, costs_amount, status, details')
        .in('payroll_list_id', ids)
    : { data: [] as Record<string, unknown>[] }
  const empIds = [...new Set((entries ?? []).map(e => String(e.employee_id)).filter(Boolean))]
  const { data: emps } = empIds.length
    ? await supabase.from('employees').select('id, first_name, last_name, pesel, birth_date, street_address, postal_code, city').in('id', empIds)
    : { data: [] as Record<string, unknown>[] }
  const empBy = new Map((emps ?? []).map(e => [String(e.id), e]))

  const people = new Map<string, Pit11>()
  const pit4r = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, employment: 0, civil: 0, total: 0 }))
  const pit8ar = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, revenue: 0, tax: 0 }))
  const zus = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, employee: 0, employer: 0, health: 0, ppk: 0, total: 0 }))

  for (const e of (entries ?? []) as Record<string, unknown>[]) {
    const m = listMonth.get(String(e.payroll_list_id))
    if (!m) continue
    const id = String(e.employee_id ?? '')
    const emp = empBy.get(id) as Record<string, unknown> | undefined
    if (!people.has(id)) {
      people.set(id, {
        person: {
          employee_id: id,
          name: emp ? `${emp.first_name ?? ''} ${emp.last_name ?? ''}`.trim() : 'Osoba spoza kartoteki',
          pesel: (emp?.pesel as string) || null,
          birth_date: (emp?.birth_date as string) || null,
          address: emp ? [emp.street_address, [emp.postal_code, emp.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '',
        },
        employment: emptyPart(),
        civil: emptyPart(),
        flat: { revenue: 0, tax: 0 },
        months: [],
      })
    }
    const p = people.get(id)!
    if (!p.months.includes(m)) p.months.push(m)
    // lista naliczona automatycznie: + wynagrodzenie chorobowe/zasiłki od płatnika i PPK pracodawcy, − przychód zwolniony (ulga dla młodych)
    const det = (e.details ?? {}) as { benefits?: unknown; ppkEmployer?: unknown; youthExempt?: unknown }
    const revenue = num(e.gross_salary) + num(e.bonuses) + num(e.other_earnings) + num(det.benefits) + num(det.ppkEmployer) - num(det.youthExempt)
    const advance = num(e.pit_tax)
    const ct = String(e.contract_type ?? '')
    const z = zus[m - 1]
    z.employee += num(e.zus_employee)
    z.employer += num(e.zus_employer)
    z.health += num(e.health_insurance)
    z.ppk += num(e.zus_ppk)
    if (ct === 'b2b') continue
    if ((ct === 'civil_law' || ct === 'task_order') && revenue > 0 && revenue <= 200) {
      // umowa o niskiej wartości: 12% ryczałtu (PIT-8AR), bez kosztów
      p.flat.revenue += revenue
      p.flat.tax += advance
      pit8ar[m - 1].revenue += revenue
      pit8ar[m - 1].tax += advance
      continue
    }
    const part = ct === 'employment_contract' || !ct ? p.employment : p.civil
    part.revenue += revenue
    part.costs += num(e.costs_amount)
    part.advance += advance
    part.social += num(e.zus_employee)
    part.health += num(e.health_insurance)
    if (part === p.employment) pit4r[m - 1].employment += advance
    else pit4r[m - 1].civil += advance
  }

  const pit11 = [...people.values()]
    .map(p => {
      for (const part of [p.employment, p.civil]) {
        for (const k of Object.keys(part) as (keyof typeof part)[]) part[k] = r2(part[k])
        part.income = r2(part.revenue - part.costs)
      }
      p.flat = { revenue: r2(p.flat.revenue), tax: r2(p.flat.tax) }
      p.months.sort((a, b) => a - b)
      return p
    })
    .filter(p => p.employment.revenue || p.civil.revenue || p.flat.revenue)
    .sort((a, b) => a.person.name.localeCompare(b.person.name, 'pl'))
  for (const r of pit4r) {
    r.employment = Math.round(r.employment)
    r.civil = Math.round(r.civil)
    r.total = r.employment + r.civil
  }
  for (const r of pit8ar) {
    r.revenue = r2(r.revenue)
    r.tax = Math.round(r.tax)
  }
  for (const z of zus) {
    z.employee = r2(z.employee); z.employer = r2(z.employer); z.health = r2(z.health); z.ppk = r2(z.ppk)
    z.total = r2(z.employee + z.employer + z.health + z.ppk)
  }
  if (pit11.some(p => !p.person.pesel)) warnings.push('Część osób nie ma numeru PESEL w kartotece. PIT-11 wymaga PESEL (albo NIP / daty urodzenia).')
  if (!inYear.length) warnings.push('Brak zatwierdzonych list płac w tym roku. Deklaracje płatnika liczymy z list płac (Kadry → Płace).')
  warnings.push('Rachunki do umów zlecenia spoza list płac nie są tu uwzględnione: dodaj je do listy płac, żeby trafiły do PIT-11 i PIT-4R.')
  return { year, pit11, pit4r, pit8ar, zus, warnings }
}

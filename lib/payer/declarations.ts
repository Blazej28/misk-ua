import { assertRead } from '@/lib/db-missing'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { round2 } from '@/lib/utils'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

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
  first_name: string
  last_name: string
  street: string | null
  postal_code: string | null
  city: string | null
  /** urząd skarbowy pracownika zapamiętany przy wysyłce PIT-11 */
  tax_office_code?: string | null
}

export interface Pit11 {
  person: PersonInfo
  employment: { revenue: number; costs: number; income: number; advance: number; social: number; health: number }
  civil: { revenue: number; costs: number; income: number; advance: number; social: number; health: number }
  /** umowy do 200 zł opodatkowane ryczałtem (nie trafiają do PIT-11) */
  flat: { revenue: number; tax: number }
  /** z części civil: umowy o dzieło (wiersz 5 PIT-11); reszta civil to zlecenia (wiersz 6) */
  task: { revenue: number; costs: number; income: number; advance: number; social: number; health: number }
  /** przychód zwolniony z PIT (ulga dla młodych) – poz. 109–111 PIT-11 */
  exempt: { employment: number; civil: number }
  months: number[]
}

export interface PayerYear {
  year: number
  pit11: Pit11[]
  /** employmentPayers – liczba osób z umową o pracę na liście w miesiącu (PIT-4R, wiersz 1) */
  pit4r: { month: number; employment: number; civil: number; total: number; employmentPayers: number }[]
  pit8ar: { month: number; revenue: number; tax: number }[]
  zus: { month: number; employee: number; employer: number; health: number; ppk: number; total: number }[]
  warnings: string[]
}

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const emptyPart = () => ({ revenue: 0, costs: 0, income: 0, advance: 0, social: 0, health: 0 })

export async function buildPayerYear(companyId: string, year: number): Promise<PayerYear> {
  const supabase = createServiceRoleClient()
  const warnings: string[] = []
  const listsRes = await allRows(
    supabase
      .from('payroll_lists')
      .select('id, payment_date, pay_period_end, status')
      .eq('company_id', companyId)
      .neq('status', 'draft'),
  )
  assertRead('listy płac', listsRes)
  const lists = listsRes.data
  const inYear = (lists ?? []).filter(l => String(l.payment_date || l.pay_period_end || '').startsWith(`${year}-`))
  const listMonth = new Map(inYear.map(l => [l.id, Number(String(l.payment_date || l.pay_period_end).slice(5, 7))]))
  const ids = [...listMonth.keys()]
  const entriesRes = ids.length
    ? await rowsIn(ids, part =>
        supabase
          .from('payroll_entries')
          .select(
            'payroll_list_id, employee_id, contract_type, gross_salary, bonuses, other_earnings, zus_employee, zus_employer, zus_ppk, pit_tax, health_insurance, costs_amount, status, details',
          )
          .in('payroll_list_id', part),
      )
    : { data: [] as Record<string, unknown>[], error: null }
  assertRead('pozycje list płac', entriesRes)
  const entries = entriesRes.data
  const empIds = [...new Set((entries ?? []).map(e => String(e.employee_id)).filter(Boolean))]
  const empsRes = empIds.length
    ? await supabase
        .from('employees')
        .select('id, first_name, last_name, pesel, birth_date, street_address, postal_code, city')
        .eq('company_id', companyId)
        .in('id', empIds)
    : { data: [] as Record<string, unknown>[], error: null }
  assertRead('pracownicy', empsRes)
  const emps = empsRes.data
  const empBy = new Map((emps ?? []).map(e => [String(e.id), e]))
  // urząd skarbowy pracownika (kolumna z migracji 329 – bez niej puste)
  const officesRes = empIds.length
    ? await supabase.from('employees').select('id, tax_office_code').eq('company_id', companyId).in('id', empIds)
    : { data: [] as Record<string, unknown>[], error: null }
  assertRead('urzędy skarbowe pracowników', officesRes)
  const offices = officesRes.data
  const officeBy = new Map(((offices ?? []) as Record<string, unknown>[]).map(e => [String(e.id), e.tax_office_code]))

  const people = new Map<string, Pit11>()
  const pit4r = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    employment: 0,
    civil: 0,
    total: 0,
    employmentPayers: 0,
  }))
  const employedInMonth = Array.from({ length: 12 }, () => new Set<string>())
  const pit8ar = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, revenue: 0, tax: 0 }))
  const zus = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    employee: 0,
    employer: 0,
    health: 0,
    ppk: 0,
    total: 0,
  }))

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
          address: emp
            ? [emp.street_address, [emp.postal_code, emp.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
            : '',
          first_name: String(emp?.first_name ?? ''),
          last_name: String(emp?.last_name ?? ''),
          street: (emp?.street_address as string) || null,
          postal_code: (emp?.postal_code as string) || null,
          city: (emp?.city as string) || null,
          tax_office_code: (officeBy.get(id) as string) || null,
        },
        employment: emptyPart(),
        civil: emptyPart(),
        flat: { revenue: 0, tax: 0 },
        task: emptyPart(),
        exempt: { employment: 0, civil: 0 },
        months: [],
      })
    }
    const p = people.get(id)!
    if (!p.months.includes(m)) p.months.push(m)
    // lista naliczona automatycznie: + wynagrodzenie chorobowe/zasiłki od płatnika, PPK pracodawcy i karta z ZFŚS ponad zwolnienie, − przychód zwolniony (ulga dla młodych)
    const det = (e.details ?? {}) as {
      benefits?: unknown
      ppkEmployer?: unknown
      youthExempt?: unknown
      sportCardZfssTaxable?: unknown
    }
    const revenue =
      num(e.gross_salary) +
      num(e.bonuses) +
      num(e.other_earnings) +
      num(det.benefits) +
      num(det.sportCardZfssTaxable) +
      num(det.ppkEmployer) -
      num(det.youthExempt)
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
    if (part === p.employment) employedInMonth[m - 1].add(id)
    if (part === p.employment) p.exempt.employment += num(det.youthExempt)
    else p.exempt.civil += num(det.youthExempt)
    if (ct === 'task_order') {
      p.task.revenue += revenue
      p.task.costs += num(e.costs_amount)
      p.task.advance += advance
      p.task.social += num(e.zus_employee)
      p.task.health += num(e.health_insurance)
    }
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
      p.exempt = { employment: round2(p.exempt.employment), civil: round2(p.exempt.civil) }
      for (const part of [p.employment, p.civil, p.task]) {
        for (const k of Object.keys(part) as (keyof typeof part)[]) part[k] = round2(part[k])
        part.income = round2(part.revenue - part.costs)
      }
      p.flat = { revenue: round2(p.flat.revenue), tax: round2(p.flat.tax) }
      p.months.sort((a, b) => a - b)
      return p
    })
    .filter(p => p.employment.revenue || p.civil.revenue || p.flat.revenue || p.exempt.employment || p.exempt.civil)
    .sort((a, b) => a.person.name.localeCompare(b.person.name, 'pl'))
  for (const r of pit4r) {
    r.employment = Math.round(r.employment)
    r.civil = Math.round(r.civil)
    r.total = r.employment + r.civil
    r.employmentPayers = employedInMonth[r.month - 1].size
  }
  for (const r of pit8ar) {
    r.revenue = round2(r.revenue)
    r.tax = Math.round(r.tax)
  }
  for (const z of zus) {
    z.employee = round2(z.employee)
    z.employer = round2(z.employer)
    z.health = round2(z.health)
    z.ppk = round2(z.ppk)
    z.total = round2(z.employee + z.employer + z.health + z.ppk)
  }
  if (pit11.some(p => !p.person.pesel))
    warnings.push('Część osób nie ma numeru PESEL w kartotece. PIT-11 wymaga PESEL (albo NIP / daty urodzenia).')
  if (!inYear.length)
    warnings.push('Brak zatwierdzonych list płac w tym roku. Deklaracje płatnika liczymy z list płac (Kadry → Płace).')
  warnings.push(
    'Rachunki do umów zlecenia spoza list płac nie są tu uwzględnione: dodaj je do listy płac, żeby trafiły do PIT-11 i PIT-4R.',
  )
  return { year, pit11, pit4r, pit8ar, zus, warnings }
}

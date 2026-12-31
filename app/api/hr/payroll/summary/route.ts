import { readChecked } from '@/lib/supabase/checked'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { buildPayrollSummary, type SummaryEntryInput } from '@/lib/hr/payroll-summary'
import { buildSummarySheet } from '@/lib/hr/payroll-summary-sheet'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { rowsIn } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const MONTHS = [
  'styczeń',
  'luty',
  'marzec',
  'kwiecień',
  'maj',
  'czerwiec',
  'lipiec',
  'sierpień',
  'wrzesień',
  'październik',
  'listopad',
  'grudzień',
]

/**
 * GET /api/hr/payroll/summary?companyId=…&month=RRRR-MM[&lists=id1,id2] – lista płac zbiorcza:
 * wszystkie listy płac i rachunków firmy z miesiąca (albo tylko wskazane) w jednym zestawieniu.
 * Zwraca listy z miesiąca (do wyboru), wiersze zestawienia (wydruk i Excel) i sumy.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const supabase = createServiceRoleClient()

  let month = sp.get('month') ?? ''
  const onlyList = sp.get('list')
  if (onlyList && !/^\d{4}-\d{2}$/.test(month)) {
    const { data: l } = await readChecked(
      supabase
        .from('payroll_lists')
        .select('pay_period_start')
        .eq('id', onlyList)
        .eq('company_id', companyId!)
        .maybeSingle(),
    )
    month = String(l?.pay_period_start ?? '').slice(0, 7)
  }
  if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: 'Wybierz miesiąc' }, { status: 400 })
  const [y, m] = month.split('-').map(Number)
  const from = `${month}-01`
  const to = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`

  const [{ data: lists, error: lErr }, { data: company }] = await Promise.all([
    supabase
      .from('payroll_lists')
      .select('id, name, status, pay_period_start, pay_period_end, payment_date, created_at')
      .eq('company_id', companyId!)
      .gte('pay_period_start', from)
      .lte('pay_period_start', to)
      .order('created_at'),
    supabase
      .from('companies')
      .select('name, nip, regon, address, street, city, postal_code')
      .eq('id', companyId!)
      .maybeSingle(),
  ])
  if (lErr)
    return NextResponse.json({ error: safeErrorText(lErr?.message) }, { status: safeErrorStatus(lErr?.message) })
  const all = (lists ?? []) as { id: string; name: string; status: string }[]

  const wanted = sp.get('lists')
  const chosenIds = new Set(
    wanted !== null ? wanted.split(',').filter(Boolean) : onlyList ? [onlyList] : all.map(l => l.id),
  )
  const chosen = all.filter(l => chosenIds.has(l.id))

  let entries: SummaryEntryInput[] = []
  if (chosen.length) {
    const { data, error } = await rowsIn(
      chosen.map(l => l.id),
      part => supabase.from('payroll_entries').select('*').in('payroll_list_id', part),
    )
    if (error)
      return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
    entries = (data ?? []) as SummaryEntryInput[]
  }
  const empIds = [...new Set(entries.map(e => e.employee_id))]
  const conIds = [...new Set(entries.map(e => e.contract_id).filter(Boolean))] as string[]
  const [emps, cons] = await Promise.all([
    empIds.length
      ? rowsIn(empIds, part => supabase.from('employees').select('*').eq('company_id', companyId!).in('id', part))
      : Promise.resolve({ data: [] }),
    conIds.length
      ? rowsIn(conIds, part =>
          supabase
            .from('employment_contracts')
            .select('id, contract_number, salary_gross, salary_type')
            .eq('company_id', companyId!)
            .in('id', part),
        )
      : Promise.resolve({ data: [] }),
  ])

  const summary = buildPayrollSummary({
    entries,
    lists: chosen,
    employees: ((emps.data ?? []) as Record<string, unknown>[]).map(e => ({
      id: String(e.id),
      first_name: (e.first_name as string | null) ?? null,
      last_name: (e.last_name as string | null) ?? null,
      bank_account: (e.bank_account as string | null) ?? null,
    })),
    contracts: (cons.data ?? []) as { id: string }[],
  })

  const c = (company ?? {}) as Record<string, string | null>
  const street = c.street || c.address || ''
  const cityLine = [c.postal_code, c.city].filter(Boolean).join(' ')
  const now = new Date()
  const rows = buildSummarySheet(summary, {
    company: c.name || 'Firma',
    addressLines: [street, c.postal_code && street.includes(c.postal_code) ? '' : cityLine],
    regon: c.regon,
    nip: c.nip,
    periodLabel: `${MONTHS[m - 1]} ${y} (${from.split('-').reverse().join('.')} – ${to.split('-').reverse().join('.')})`,
    listNames: chosen.map(l => l.name),
    printedBy: auth.access.user.name || null,
    printedAt: now.toLocaleDateString(APP_LOCALE, { timeZone: APP_TIME_ZONE }),
  })

  return NextResponse.json({
    month,
    lists: all.map(l => ({ id: l.id, name: l.name, status: l.status, selected: chosenIds.has(l.id) })),
    totals: summary.totals,
    people: summary.people.length,
    rows,
    fileName: `lista-plac-zbiorcza-${month}`,
  })
}

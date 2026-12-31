import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { txRpc } from '@/lib/supabase/tx-rpc'
import { requireHrAccessForPayroll } from '@/lib/hr/access'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import {
  calculatePayroll,
  type PayrollAbsenceInput,
  type PayrollContractType,
  type PayrollYtd,
} from '@/lib/hr/payroll-engine'
import { birthFromPesel } from '@/lib/hr/sickness'
import { fpReliefActive } from '@/lib/zus/person-fields'
import { loadPayrollParams } from '@/lib/hr/payroll-params-server'
import { earlierListsInTaxYear, type PayrollListDates } from '@/lib/hr/payroll-tax-year'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { round2 } from '@/lib/utils'
import { payrollSportCard, ZFSS_PIT_EXEMPT_LIMIT, type SportCard } from '@/lib/hr/sport-cards'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const TYPES: PayrollContractType[] = ['employment_contract', 'civil_law', 'task_order']
const LOCKED = ['approved_by_accountant', 'paid', 'booked', 'archived']

const MISSING_TABLE = /does not exist|schema cache/i

/** Błąd odczytu przerywa przeliczenie przed zapisem: lepiej „spróbuj ponownie” niż lista policzona od zera. */
function readFailed(what: string, message: string) {
  console.error('[payroll-calculate]', what, message)
  return NextResponse.json(
    { error: `Nie udało się odczytać ${what}. Lista nie została zmieniona – spróbuj ponownie za chwilę.` },
    { status: 503 },
  )
}

/**
 * POST – nalicza listę płac: dla każdej aktywnej umowy w miesiącu listy liczy pensję, nieobecności,
 * składki, PIT i PPK, a potem zastępuje wpisy listy nowymi (lista zatwierdzona/wypłacona jest zablokowana).
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('payroll_lists', id, { permission: 'hr', module: 'hr', write: true })
  if (g.error) return g.error
  const auth = await requireHrAccessForPayroll(id, { write: true })
  if (auth.error) return auth.error
  const companyId = auth.companyId
  const supabase = createServiceRoleClient()

  const { data: list, error: lErr } = await supabase.from('payroll_lists').select('*').eq('id', id).maybeSingle()
  if (lErr) return readFailed('listy płac', lErr.message)
  if (!list) return NextResponse.json({ error: 'Nie znaleziono listy płac' }, { status: 404 })
  const lockedAnswer = () =>
    NextResponse.json({ error: 'Lista jest zatwierdzona albo wypłacona – nie można jej przeliczyć' }, { status: 409 })
  if (LOCKED.includes(String(list.status))) return lockedAnswer()
  const month = String(list.pay_period_start ?? '').slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: 'Lista nie ma okresu' }, { status: 400 })
  const from = `${month}-01`
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
  const to = `${month}-${String(lastDay).padStart(2, '0')}`
  const year = month.slice(0, 4)
  // Rok podatkowy i składkowy = rok wypłaty (art. 11 ust. 1 ustawy o PIT: przychód otrzymany; ZUS: data wypłaty),
  // jak w PIT-11/PIT-4R (lib/payer/declarations.ts). Płace za 12.2026 wypłacone w 01.2027 liczą się do 2027.
  const settleDate = String(list.payment_date ?? list.pay_period_end ?? to).slice(0, 10)
  const taxYear = /^\d{4}-\d{2}-\d{2}$/.test(settleDate) ? settleDate.slice(0, 4) : year

  const { data: contracts, error: cErr } = await allRows(
    supabase
      .from('employment_contracts')
      .select(
        'id, employee_id, contract_type, salary_gross, salary_type, hours_per_week, start_date, end_date, termination_date, is_active',
      )
      .eq('company_id', companyId)
      .lte('start_date', to),
  )
  if (cErr)
    return NextResponse.json({ error: safeErrorText(cErr?.message) }, { status: safeErrorStatus(cErr?.message) })
  const active = (contracts ?? []).filter(c => {
    const end = (c.termination_date as string | null) ?? (c.end_date as string | null)
    return TYPES.includes(c.contract_type as PayrollContractType) && (!end || end >= from) && num(c.salary_gross) > 0
  })
  if (!active.length)
    return NextResponse.json(
      { error: 'Brak umów z wynagrodzeniem w tym miesiącu. Dodaj umowy w Kadry → Umowy.' },
      { status: 400 },
    )

  const empIds = [...new Set(active.map(c => String(c.employee_id)))]
  const [
    { data: emps, error: eErr },
    { data: absences, error: aErr },
    { data: prevLists, error: pErr },
    sportCardsRes,
  ] = await Promise.all([
    rowsIn(empIds, part => supabase.from('employees').select('*').in('id', part)),
    rowsIn(empIds, part =>
      supabase
        .from('absences')
        .select('employee_id, absence_type, start_date, end_date, amount, paid_by, rsa_code, status')
        .eq('company_id', companyId)
        .in('employee_id', part)
        .lte('start_date', to)
        .gte('end_date', from),
    ),
    // listy, które mogły zostać wypłacone w roku podatkowym tej listy (także za listopad i grudzień roku wcześniej)
    allRows(
      supabase
        .from('payroll_lists')
        .select('id, pay_period_start, pay_period_end, payment_date')
        .eq('company_id', companyId)
        .neq('id', id)
        .gte('pay_period_start', `${Number(taxYear) - 1}-11-01`)
        .lte('pay_period_start', to),
    ),
    // karty sportowe (Kadry → Karty sportowe) obowiązujące w miesiącu listy
    supabase
      .from('employee_sport_cards')
      .select(
        'employee_id, worker_id, person_name, provider, variant, valid_from, valid_to, monthly_price, employee_share, funding',
      )
      .eq('company_id', companyId)
      .in('employee_id', empIds)
      .lte('valid_from', to),
  ])
  // Chwilowy błąd odczytu nie może wyglądać jak brak nieobecności, pracowników albo poprzednich list (audyt A-05)
  if (eErr) return readFailed('pracowników', eErr.message)
  if (aErr) return readFailed('nieobecności', aErr.message)
  if (pErr) return readFailed('wcześniejszych list płac', pErr.message)
  if (sportCardsRes.error && !MISSING_TABLE.test(sportCardsRes.error.message))
    return readFailed('kart sportowych', sportCardsRes.error.message)
  // baza bez migracji 410 – lista liczy się bez kart
  const sportCards = (sportCardsRes.error ? [] : (sportCardsRes.data ?? [])).map(c => ({
    ...c,
    employee_id: c.employee_id ? String(c.employee_id) : null,
    monthly_price: num(c.monthly_price),
    employee_share: num(c.employee_share),
  })) as unknown as SportCard[]
  const prevIds = earlierListsInTaxYear(
    (prevLists ?? []) as PayrollListDates[],
    { pay_period_start: from, payment_date: list.payment_date ?? null, pay_period_end: list.pay_period_end ?? to },
    taxYear,
  )
  const { data: prevEntries, error: peErr } = prevIds.length
    ? await rowsIn(prevIds, part =>
        supabase
          .from('payroll_entries')
          .select('employee_id, gross_salary, social_security, zus_employee, details')
          .in('payroll_list_id', part),
      )
    : { data: [] as Record<string, unknown>[], error: null }
  if (peErr) return readFailed('wpisów wcześniejszych list płac', peErr.message)

  // premie wpisane na tej liście zostają przy przeliczeniu
  const { data: current, error: curErr } = await supabase
    .from('payroll_entries')
    .select('contract_id, employee_id, bonuses')
    .eq('payroll_list_id', id)
  if (curErr) return readFailed('premii z tej listy', curErr.message)
  const bonusBy = new Map((current ?? []).map(x => [`${x.employee_id}|${x.contract_id ?? ''}`, num(x.bonuses)]))

  const ytdBy = new Map<string, PayrollYtd>()
  const zfssExemptBy = new Map<string, number>()
  for (const e of (prevEntries ?? []) as Record<string, unknown>[]) {
    const k = String(e.employee_id)
    const d = (e.details ?? {}) as Record<string, unknown>
    const y = ytdBy.get(k) ?? { socialBase: 0, taxBase: 0, youthExempt: 0 }
    zfssExemptBy.set(k, (zfssExemptBy.get(k) ?? 0) + num(d.sportCardZfssExempt))
    y.socialBase += num(d.socialBase ?? (num(e.zus_employee) > 0 ? e.gross_salary : 0))
    y.taxBase += num(d.taxBase)
    y.youthExempt += num(d.youthExempt)
    ytdBy.set(k, y)
  }

  const { data: zusSet, error: zErr } = await supabase
    .from('zus_client_settings')
    .select('accident_rate')
    .eq('company_id', companyId)
    .maybeSingle()
  if (zErr) return readFailed('ustawień ZUS', zErr.message)
  const accidentRatePct = num(zusSet?.accident_rate) > 0 ? num(zusSet!.accident_rate) : undefined
  const warnings: string[] = []
  const { params: taxParams, exact, readError } = await loadPayrollParams(supabase, Number(taxYear))
  if (readError) return readFailed('parametrów płacowych', readError)
  if (!exact)
    warnings.push(
      `Brak parametrów płacowych na ${taxYear} r. – użyto stawek z poprzedniego roku. Sprawdź Ustawienia wynagrodzeń.`,
    )
  // Płaca minimalna (ostrzeżenie i próg FP) wg okresu pracy; progi PIT, limity i stawki wg roku wypłaty
  const payrollParams =
    taxYear === year
      ? taxParams
      : { ...taxParams, minWage: (await loadPayrollParams(supabase, Number(year))).params.minWage }
  if (taxYear !== year)
    warnings.push(
      `Wypłata w ${taxYear} r. za pracę w ${year} r.: zaliczka PIT, próg 120 000 грн, ulga dla młodych i limit 30-krotności liczą się do ${taxYear} r. (data wypłaty).`,
    )
  else if (!list.payment_date && month.endsWith('-12'))
    warnings.push(
      `Lista za grudzień bez daty wypłaty – liczona do ${year} r. Jeśli wypłata będzie w styczniu, ustaw datę wypłaty i przelicz listę.`,
    )

  const empBy = new Map((emps ?? []).map(e => [String(e.id), e as Record<string, unknown>]))
  const rows: Record<string, unknown>[] = []
  // karta sportowa idzie raz na osobę: na umowę o pracę, a gdy jej nie ma – na pierwszą umowę z listy
  const cardContractBy = new Map<string, string>()
  for (const c of [...active].sort(
    (a, b) => Number(b.contract_type === 'employment_contract') - Number(a.contract_type === 'employment_contract'),
  ))
    if (!cardContractBy.has(String(c.employee_id))) cardContractBy.set(String(c.employee_id), String(c.id))
  let zfssWarned = false
  for (const c of active) {
    const e = empBy.get(String(c.employee_id))
    if (!e || e.status === 'terminated') continue
    const name = `${e.first_name ?? ''} ${e.last_name ?? ''}`.trim()
    const abs: PayrollAbsenceInput[] = (absences ?? [])
      .filter(a => String(a.employee_id) === String(e.id) && a.status !== 'rejected' && a.status !== 'cancelled')
      .map(a => ({
        type: String(a.absence_type),
        from: String(a.start_date),
        to: String(a.end_date),
        amount: num(a.amount),
        paidBy: a.paid_by === 'payer' || a.paid_by === 'zus' ? a.paid_by : null,
        rsaCode: (a.rsa_code as string | null) ?? null,
      }))
    const end = (c.termination_date as string | null) ?? (c.end_date as string | null)
    const card =
      cardContractBy.get(String(e.id)) === String(c.id)
        ? payrollSportCard(sportCards, String(e.id), month, zfssExemptBy.get(String(e.id)) ?? 0)
        : null
    if (card && card.incomeZfss > 0 && !zfssWarned) {
      zfssWarned = true
      warnings.push(
        `Karty sportowe z ZFŚS: zwolnienie z PIT do ${ZFSS_PIT_EXEMPT_LIMIT} грн rocznie obejmuje wszystkie świadczenia z funduszu – jeśli pracownik dostał w tym roku inne świadczenia z ZFŚS, sprawdź kwotę zwolnioną.`,
      )
    }
    const r = calculatePayroll({
      month,
      accidentRatePct,
      bonus: bonusBy.get(`${e.id}|${c.id}`) ?? 0,
      sportCard: card ?? undefined,
      params: payrollParams,
      ytd: ytdBy.get(String(e.id)) ?? { socialBase: 0, taxBase: 0, youthExempt: 0 },
      absences: c.contract_type === 'employment_contract' ? abs : [],
      employee: {
        id: String(e.id),
        name,
        birthDate: (e.birth_date as string | null)?.slice(0, 10) ?? birthFromPesel(e.pesel as string | null),
        pesel: (e.pesel as string | null) ?? null,
        pit2: e.pit2 !== false,
        ppk: e.ppk === true,
        elevatedCosts: e.elevated_costs === true,
        youthRelief: e.youth_relief !== false,
        student: e.student === true,
        voluntarySickness: e.voluntary_sickness !== false,
        fpRelief: fpReliefActive(e.fp_relief, e.fp_relief_until, month),
      },
      contract: {
        id: String(c.id),
        type: c.contract_type as PayrollContractType,
        salary: num(c.salary_gross),
        salaryType: (c.salary_type as 'monthly' | 'hourly' | 'project-based') ?? 'monthly',
        hoursPerWeek: num(c.hours_per_week) || 40,
        startDate: String(c.start_date).slice(0, 10),
        endDate: end ? end.slice(0, 10) : null,
      },
    })
    for (const w of r.warnings) warnings.push(`${name}: ${w}`)
    rows.push({
      company_id: companyId,
      payroll_list_id: id,
      employee_id: e.id,
      contract_id: c.id,
      contract_type: r.contractType,
      civil_law_type: r.contractType === 'civil_law' ? (e.student === true ? 'student' : 'full_zus') : null,
      gross_salary: round2(r.salary - r.bonus - r.sportCardIncome),
      bonuses: r.bonus,
      // karta sportowa ze środków firmy: przychód w naturze w podstawie ZUS (DRA/RCA) i PIT (PIT-11)
      other_earnings: r.sportCardIncome,
      zus_employee: r.socialEmployee,
      social_security: r.socialEmployee,
      zus_employer: r.employerCost,
      zus_ppk: r.ppkEmployee,
      pit_tax: r.pit,
      pit_tax_advanced: r.pit,
      health_insurance: r.health,
      other_deductions: r.sportCardDeduction,
      net_salary: r.net,
      costs_amount: r.costs,
      status: 'calculated',
      notes: r.lines.map(l => `${l.label}: ${l.amount.toFixed(2)}`).join('\n'),
      details: { ...r, name, sportCardZfssExempt: card?.zfssExempt ?? 0 },
      created_by: auth.access.user.id,
    })
  }

  const sum = (k: string) => round2(rows.reduce((a, x) => a + num(x[k]), 0))
  const benefits = round2(rows.reduce((a, x) => a + num((x.details as { benefits?: number } | undefined)?.benefits), 0))
  const totals = {
    total_gross: round2(sum('gross_salary') + sum('bonuses') + sum('other_earnings') + benefits),
    total_net: sum('net_salary'),
    total_company_contributions: sum('zus_employer'),
  }
  // Wpisy, sumy i status w jednej transakcji (misk_recalc_payroll_list); NULL = listę właśnie ktoś zatwierdził
  const done = await txRpc<number | null>(
    'misk_recalc_payroll_list',
    {
      p_list: id,
      p_company: companyId,
      p_rows: rows,
      p_gross: totals.total_gross,
      p_net: totals.total_net,
      p_contributions: totals.total_company_contributions,
    },
    supabase,
  )
  if (done.error)
    return NextResponse.json(
      { error: safeErrorText(done.error.message) },
      { status: safeErrorStatus(done.error.message) },
    )
  if (!done.missing && done.data === null) return lockedAnswer()
  let lockedMeanwhile = false
  if (done.missing) {
    // Baza bez migracji 540. Usunięcie starych wpisów i zapis nowych z blokadą listy (migracja 333, D1-04):
    // błąd zapisu nie zostawia pustej listy, a dwa równoległe „Przelicz” nie dublują wpisów
    const rpc = await supabase.rpc('misk_replace_payroll_entries', { p_list_id: id, p_rows: rows })
    if (rpc.error && !/misk_replace_payroll_entries|PGRST202|42883/.test(`${rpc.error.code} ${rpc.error.message}`))
      return NextResponse.json(
        { error: safeErrorText(rpc.error.message) },
        { status: safeErrorStatus(rpc.error.message) },
      )
    if (rpc.error) {
      // baza bez funkcji z migracji 333 – zapis jak dawniej
      // stare wpisy usuwamy dopiero po zapisie nowych: błąd nie zostawia pustej listy
      const { data: before, error: beforeErr } = await supabase
        .from('payroll_entries')
        .select('id')
        .eq('payroll_list_id', id)
      if (beforeErr) return readFailed('wpisów listy', beforeErr.message)
      let ins = await supabase.from('payroll_entries').insert(rows).select('id')
      if (ins.error && /details/.test(ins.error.message)) {
        // baza bez kolumny details (migracja 150 nieuruchomiona) – zapis bez szczegółów
        ins = await supabase
          .from('payroll_entries')
          .insert(rows.map(({ details: _d, ...x }) => x))
          .select('id')
      }
      if (ins.error)
        return NextResponse.json(
          { error: safeErrorText(ins.error?.message) },
          { status: safeErrorStatus(ins.error?.message) },
        )
      if (before?.length) {
        const { error: dropErr } = await supabase
          .from('payroll_entries')
          .delete()
          .in(
            'id',
            before.map(x => x.id),
          )
        if (dropErr)
          return NextResponse.json(
            { error: safeErrorText(dropErr.message) },
            { status: safeErrorStatus(dropErr.message) },
          )
      }
    }

    // Zatwierdzenie zapisane tuż po podmianie wpisów zostaje: status zmieniamy tylko liście nadal otwartej (SEC-31)
    const { data: saved, error: saveErr } = await supabase
      .from('payroll_lists')
      .update({ ...totals, status: 'calculated', updated_at: new Date().toISOString() })
      .eq('id', id)
      .not('status', 'in', `(${LOCKED.join(',')})`)
      .select('id')
    if (saveErr)
      return NextResponse.json({ error: safeErrorText(saveErr.message) }, { status: safeErrorStatus(saveErr.message) })
    lockedMeanwhile = !saved?.length
    // Wpisy są już nowe, więc sumy muszą się z nimi zgadzać także na liście zatwierdzonej przed chwilą
    if (lockedMeanwhile) {
      const { error: sumErr } = await supabase
        .from('payroll_lists')
        .update({ ...totals, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (sumErr)
        return NextResponse.json({ error: safeErrorText(sumErr.message) }, { status: safeErrorStatus(sumErr.message) })
    }
  }
  await supabase.from('payroll_audit_log').insert([
    {
      company_id: companyId,
      payroll_list_id: id,
      action: 'calculated',
      entity_type: 'payroll_list',
      changes: { entries: rows.length, ...totals },
      changed_by: auth.access.user.id,
    },
  ])

  if (lockedMeanwhile)
    return NextResponse.json(
      {
        error:
          'W trakcie przeliczania ktoś zatwierdził tę listę. Zatwierdzenie zostało, a kwoty są już przeliczone – sprawdź je i w razie potrzeby cofnij zatwierdzenie.',
      },
      { status: 409 },
    )
  return NextResponse.json({ entries: rows.length, totals, warnings })
}

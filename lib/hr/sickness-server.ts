import type { SupabaseClient } from '@supabase/supabase-js'
import {
  addDays,
  BENEFIT_TYPES,
  benefitBase,
  benefitPart,
  birthFromPesel,
  employerDaysLimit,
  splitSickLeave,
  waitingPeriodEnd,
  type SickCause,
  type SickPart,
} from './sickness'
import { countsForSickness } from '@/lib/hr/seniority'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Dane do wyliczenia L4 pracownika: podstawa ze średniej z list płac z 12 miesięcy przed miesiącem choroby
 * (albo z pensji w umowie), dni wynagrodzenia chorobowego wykorzystane w roku, czy płatnik wypłaca zasiłki.
 */
export interface SickCalc {
  base: number
  baseSource: string
  limit: number
  usedDays: number
  paysBenefits: boolean
  /** pierwszy dzień po okresie wyczekiwania (null – spełniony albo zwolnienie) */
  paidFrom: string | null
  waitingNote: string
  parts: SickPart[]
}

const monthsBack = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 - n, 1))
  return d.toISOString().slice(0, 10)
}

export async function computeSickLeave(
  supabase: SupabaseClient,
  opts: {
    companyId: string
    employeeId: string
    from: string
    to: string
    cause: SickCause
    letter?: string | null
    excludeId?: string | null
    base?: number | null
    /** rodzaj nieobecności: sick_leave albo zasiłek (maternity, parental, paternity, care) */
    type?: string
    code?: string | null
    rate?: number | null
  },
): Promise<SickCalc | null> {
  const { data: emp } = await supabase
    .from('employees')
    .select('id, pesel, birth_date, hire_date, waiting_exempt')
    .eq('id', opts.employeeId)
    .eq('company_id', opts.companyId)
    .maybeSingle()
  if (!emp) return null
  const month = opts.from.slice(0, 7)
  const year = opts.from.slice(0, 4)

  const [lists, used, settings, contract, periods, benefitBefore] = await Promise.all([
    allRows(
      supabase
        .from('payroll_lists')
        .select('id, pay_period_start')
        .eq('company_id', opts.companyId)
        .neq('status', 'draft')
        .gte('pay_period_start', monthsBack(month, 12))
        .lt('pay_period_start', `${month}-01`),
    ),
    supabase
      .from('absences')
      .select('id, days_count, start_date')
      .eq('company_id', opts.companyId)
      .eq('employee_id', opts.employeeId)
      .eq('rsa_code', '331')
      .gte('start_date', `${year}-01-01`)
      .lt('start_date', opts.from),
    supabase.from('zus_client_settings').select('pays_benefits').eq('company_id', opts.companyId).maybeSingle(),
    supabase
      .from('employment_contracts')
      .select('salary_gross, is_active, start_date')
      .eq('employee_id', opts.employeeId)
      .order('start_date', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from('insurance_periods').select('*').eq('employee_id', opts.employeeId),
    // Zasiłek chorobowy trwający do dnia przed tym zwolnieniem (także z poprzedniego roku)
    supabase
      .from('absences')
      .select('id, status')
      .eq('company_id', opts.companyId)
      .eq('employee_id', opts.employeeId)
      .eq('rsa_code', '313')
      .eq('end_date', addDays(opts.from, -1)),
  ])

  let base = 0
  let baseSource = ''
  if (opts.base && opts.base > 0) {
    base = Math.round(opts.base * 100) / 100
    baseSource = 'wpisana ręcznie'
  } else {
    const periodBy = new Map((lists.data ?? []).map(l => [String(l.id), String(l.pay_period_start).slice(0, 7)]))
    if (periodBy.size) {
      const { data: entries } = await supabase
        .from('payroll_entries')
        .select('payroll_list_id, gross_salary, bonuses, other_earnings')
        .eq('employee_id', opts.employeeId)
        .in('payroll_list_id', [...periodBy.keys()])
      const byMonth = new Map<string, number>()
      for (const e of entries ?? []) {
        const mo = periodBy.get(String(e.payroll_list_id))
        if (!mo) continue
        byMonth.set(
          mo,
          (byMonth.get(mo) ?? 0) + Number(e.gross_salary ?? 0) + Number(e.bonuses ?? 0) + Number(e.other_earnings ?? 0),
        )
      }
      base = benefitBase([...byMonth.values()])
      if (base > 0) baseSource = `średnia z list płac (${byMonth.size} mies.) minus składki pracownika 13,71%`
    }
    if (!base && Number(contract.data?.salary_gross) > 0) {
      base = benefitBase([Number(contract.data!.salary_gross)])
      baseSource = 'pensja z umowy minus składki pracownika 13,71%'
    }
  }

  // Kolejne zwolnienie bez dnia przerwy po zasiłku: nieprzerwana niezdolność do pracy, więc dalej zasiłek, a nie nowy
  // limit 33 / 14 dni od 1 stycznia (art. 92 KP; komentarz ZUS do ustawy zasiłkowej)
  const benefitContinues = (benefitBefore.data ?? []).some(
    a => a.id !== opts.excludeId && a.status !== 'rejected' && a.status !== 'cancelled',
  )
  const usedDays = (used.data ?? [])
    .filter(a => a.id !== opts.excludeId)
    .reduce((a, r) => a + Number(r.days_count ?? 0), 0)
  const limit = employerDaysLimit(emp.birth_date ?? birthFromPesel(emp.pesel), Number(year))
  const paysBenefits = !!settings.data?.pays_benefits
  const type = opts.type ?? 'sick_leave'
  if (type !== 'sick_leave') {
    const def = BENEFIT_TYPES[type]
    if (!def) return null
    const code = opts.code && /^\d{3}$/.test(opts.code) ? opts.code : def.codes[0]
    const rate = opts.rate && opts.rate > 0 && opts.rate <= 100 ? opts.rate : def.rates[0]
    return {
      base,
      baseSource,
      limit,
      usedDays,
      paysBenefits,
      paidFrom: null,
      waitingNote: '',
      parts: [benefitPart({ code, from: opts.from, to: opts.to, base, rate, paysBenefits })],
    }
  }
  const hire = (emp.hire_date as string | null) ?? null
  const exempt = emp.waiting_exempt === 'graduate' || emp.waiting_exempt === 'ten_years'
  const prior = ((periods.data ?? []) as { date_from: string; date_to: string | null; kind?: string | null }[])
    .filter(p => countsForSickness(p.kind))
    .map(p => ({ from: p.date_from, to: p.date_to }))
  const paidFrom = waitingPeriodEnd({ start: hire, periods: prior, exempt })
  const waitingNote = !hire
    ? 'brak daty zatrudnienia – okres wyczekiwania nie sprawdzony'
    : exempt
      ? 'bez okresu wyczekiwania (zwolnienie wpisane w kartotece)'
      : paidFrom && paidFrom > opts.from
        ? `okres wyczekiwania do ${paidFrom} – wcześniejsze dni bez świadczenia (kod 151)${prior.length ? '' : '; brak historii ubezpieczeń w kartotece'}`
        : prior.length
          ? 'okres wyczekiwania spełniony (z historią ubezpieczeń)'
          : 'okres wyczekiwania spełniony'
  const continued = benefitContinues && opts.cause !== 'work_accident'
  const parts = splitSickLeave({
    from: opts.from,
    to: opts.to,
    cause: opts.cause,
    base,
    usedDays: benefitContinues ? limit : usedDays,
    limit,
    nextYearLimit: employerDaysLimit(emp.birth_date ?? birthFromPesel(emp.pesel), Number(year) + 1),
    paysBenefits,
    letter: opts.letter,
    paidFrom,
  })
  return {
    base,
    baseSource,
    limit,
    usedDays,
    paysBenefits,
    paidFrom,
    waitingNote: continued
      ? `${waitingNote}; ciąg dalszy zasiłku bez dnia przerwy – bez nowego limitu dni`
      : waitingNote,
    parts,
  }
}

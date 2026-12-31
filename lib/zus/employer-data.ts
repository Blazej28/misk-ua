import { assertRead } from '@/lib/db-missing'
import type { SupabaseClient } from '@supabase/supabase-js'
import { computeRow } from '@/lib/hr/attendance/compute'
import { monthRowSchema } from '@/lib/hr/attendance/rows-schema'
import type { Worker } from '@/lib/hr/attendance/types'
import type { SickPayRow } from './sickness-data'
import { disabilityDigit, fpReliefActive, pensionDigit, personId } from './person-fields'
import { personKey as nameKey } from '@/lib/hr/accountant-payroll'
import {
  CIVIL_TITLE,
  EMPLOYEE_TITLE,
  fpExemptByAge,
  personKey,
  RATES,
  workerContributions,
  type RcaPerson,
} from './kedu'
import { round2 } from '@/lib/utils'
import { voluntarySicknessCap } from '@/lib/settlement/zus'
import { rowsIn, allRows } from '@/lib/supabase/fetch-all'

/**
 * Osoby do raportów RCA za miesiąc rozliczenia (składki za miesiąc, w którym wypłacono wynagrodzenie):
 *  - listy płac (Kadry → Płace) z datą wypłaty w tym miesiącu: umowa o pracę (05 kod 0110) i zlecenie (0411),
 *  - rachunki do umów zlecenia z list obecności z datą wystawienia w tym miesiącu.
 * Składki liczone od nowa od przychodu (lista płac trzyma tylko sumy), z ostrzeżeniem, gdy różnią się od zapisanych.
 * Rachunek z list obecności osoby, która jest już jako zlecenie na liście płac/rachunków z wypłatą w tym miesiącu
 * (np. lista rachunków wgrana od księgowej), jest pomijany – bez liczenia tej samej osoby dwa razy.
 * `attendanceOnly`: tylko rachunki z list obecności (szacunek do „Do zapłaty”, listy płac liczone osobno);
 * `billsPit` – suma zaliczek PIT z tych rachunków.
 */

interface Raw {
  lastName: string
  firstName: string
  pesel: string
  kind: 'employee' | 'civil'
  base: number
  sickness: boolean
  healthOnly: boolean
  workTime?: { num: number; den: number }
  storedInsured: number | null
  /** część podstawy ponad roczny limit emerytalno-rentowy (30-krotność) wg listy płac */
  overCap?: number
  /** z listy płac: umowa, pensja przeliczona na pełny miesiąc (próg FP), zdrowotna obniżona do zaliczki */
  contractId?: string
  fpMonthly?: number
  storedHealth?: number
  healthCapped?: boolean
  /** wpłata podstawowa pracodawcy do PPK, gdy pracownik oszczędza w PPK (lista płac ma wpłatę pracownika) */
  ppkPayer: number
  source: string
  idType: 'P' | '1' | '2'
  pensionDigit: string
  disabilityDigit: string
  /** ulga w FP i FGŚP w tym miesiącu */
  fpRelief: boolean
}

type ZusFields = {
  pesel?: string | null
  id_doc_type?: string | null
  id_doc_number?: string | null
  zus_pension_right?: string | null
  zus_disability?: string | null
  fp_relief?: string | null
  fp_relief_until?: string | null
}
const zusOf = (x: ZusFields, month: string) => {
  const id = personId(x)
  return {
    pesel: id?.number ?? String(x.pesel ?? ''),
    idType: id?.type ?? ('P' as const),
    pensionDigit: pensionDigit(x.zus_pension_right),
    disabilityDigit: disabilityDigit(x.zus_disability),
    fpRelief: fpReliefActive(x.fp_relief, x.fp_relief_until, month),
  }
}

/** podstawowa wpłata pracodawcy do PPK: 1,5% wynagrodzenia */
const PPK_PAYER_RATE = 0.015
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

/** Podstawa osoby w przeliczeniu na pełny miesiąc: jedna umowa liczy się raz, choć ma kilka list w miesiącu. */
function monthlyBase(g: Raw[]): number | undefined {
  if (!g.some(x => x.fpMonthly)) return undefined
  const byContract = new Map<string, number>()
  g.forEach((x, i) => {
    const k = x.contractId || `#${i}`
    byContract.set(k, Math.max(byContract.get(k) ?? 0, x.fpMonthly ?? x.base))
  })
  return round2([...byContract.values()].reduce((a, v) => a + v, 0))
}

/**
 * Część wynagrodzenia ponad roczny limit podstawy emerytalnej i rentowej, tak jak policzyła ją lista płac. Lista
 * sprzed zapisywania `pensionBase` ma samą składkę: niższa niż od całej podstawy oznacza przekroczony limit.
 */
function overAnnualCap(d: {
  socialBase?: number
  pensionBase?: number
  breakdown?: { employee?: { pension?: number } }
}): number {
  const social = num(d.socialBase)
  const pension = d.breakdown?.employee?.pension
  if (!social || (d.pensionBase == null && pension == null)) return 0
  if (d.pensionBase != null) return round2(Math.max(0, social - num(d.pensionBase)))
  return round2(social * RATES.pension) - num(pension) < 0.015 ? 0 : round2(social - num(pension) / RATES.pension)
}

function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return { from: `${month}-01`, to: `${next}-01` }
}

export async function collectRcaPersons(
  supabase: SupabaseClient,
  companyId: string,
  month: string,
  opts: { accidentRatePct: number; minWage: number; sickPay?: SickPayRow[]; attendanceOnly?: boolean },
): Promise<{ persons: RcaPerson[]; warnings: string[]; billsPit: number }> {
  const { from, to } = monthRange(month)
  const warnings: string[] = []
  const raws: Raw[] = []
  const civilOnLists = new Set<string>()
  let billsPit = 0

  // 1) listy płac z wypłatą w miesiącu
  const listsRes = await supabase
    .from('payroll_lists')
    .select('id')
    .eq('company_id', companyId)
    .neq('status', 'draft')
    .gte('payment_date', from)
    .lt('payment_date', to)
  assertRead('listy płac', listsRes)
  const lists = listsRes.data
  const listIds = (lists ?? []).map(l => String(l.id))
  if (listIds.length) {
    const entriesRes = await rowsIn(listIds, part =>
      supabase
        .from('payroll_entries')
        .select(
          'employee_id, contract_id, contract_type, civil_law_type, gross_salary, bonuses, other_earnings, zus_employee, zus_ppk, health_insurance, details',
        )
        .in('payroll_list_id', part),
    )
    assertRead('pozycje list płac', entriesRes)
    const entries = entriesRes.data
    const empIds = [...new Set((entries ?? []).map(e => String(e.employee_id)))]
    const contractIds = [
      ...new Set(
        (entries ?? [])
          .map(e => e.contract_id)
          .filter(Boolean)
          .map(String),
      ),
    ]
    const [empsRes, contractsRes] = await Promise.all([
      empIds.length
        ? supabase
            .from('employees')
            .select(
              'id, first_name, last_name, pesel, id_doc_type, id_doc_number, zus_pension_right, zus_disability, fp_relief, fp_relief_until',
            )
            .eq('company_id', companyId)
            .in('id', empIds)
        : Promise.resolve({ data: [] as Record<string, unknown>[], error: null }),
      contractIds.length
        ? supabase
            .from('employment_contracts')
            .select('id, hours_per_week')
            .eq('company_id', companyId)
            .in('id', contractIds)
        : Promise.resolve({ data: [] as Record<string, unknown>[], error: null }),
    ])
    assertRead('pracownicy i umowy', empsRes, contractsRes)
    const emps = empsRes.data
    const contracts = contractsRes.data
    const empBy = new Map((emps ?? []).map(e => [String(e.id), e as Record<string, unknown>]))
    const hoursBy = new Map(
      (contracts ?? []).map(c => [String(c.id), num((c as Record<string, unknown>).hours_per_week)]),
    )
    for (const e of (entries ?? []) as Record<string, unknown>[]) {
      const type = String(e.contract_type ?? '')
      if (type === 'civil_law' || type === 'task_order') {
        const emp = empBy.get(String(e.employee_id))
        if (emp) civilOnLists.add(nameKey(`${emp.first_name ?? ''} ${emp.last_name ?? ''}`))
      }
      if (opts.attendanceOnly) continue
      if (type !== 'employment_contract' && type !== 'civil_law') continue
      const clt = String(e.civil_law_type ?? 'full_zus')
      if (type === 'civil_law' && ['no_contributions', 'student', 'self_employed'].includes(clt)) continue
      const emp = empBy.get(String(e.employee_id)) ?? {}
      const base = round2(num(e.gross_salary) + num(e.bonuses) + num(e.other_earnings))
      if (base <= 0) continue
      const stored = num(e.zus_employee)
      const details = (e.details ?? {}) as {
        fpMonthly?: number
        healthCapped?: boolean
        socialBase?: number
        pensionBase?: number
        breakdown?: { employee?: { pension?: number } }
      }
      let workTime: Raw['workTime']
      if (type === 'employment_contract') {
        const h = hoursBy.get(String(e.contract_id ?? '')) ?? 0
        if (h > 0 && h < 40) {
          const g = gcd(Math.round(h * 2), 80)
          workTime = { num: Math.round(h * 2) / g, den: 80 / g }
        } else workTime = { num: 1, den: 1 }
      }
      raws.push({
        lastName: String(emp.last_name ?? ''),
        firstName: String(emp.first_name ?? ''),
        ...zusOf(emp as ZusFields, month),
        kind: type === 'employment_contract' ? 'employee' : 'civil',
        base,
        overCap: overAnnualCap(details),
        // przy zleceniu z listy płac: chorobowa, gdy pobrano ok. 13,71% (9,76 + 1,5 + 2,45)
        sickness: type === 'employment_contract' || stored >= base * 0.137 - 0.05,
        healthOnly: type === 'civil_law' && clt === 'healthcare_only',
        workTime,
        storedInsured: stored,
        contractId: String(e.contract_id ?? ''),
        fpMonthly: num(details.fpMonthly) || undefined,
        storedHealth: num(e.health_insurance),
        healthCapped: details.healthCapped === true,
        ppkPayer: num(e.zus_ppk) > 0 ? round2(base * PPK_PAYER_RATE) : 0,
        source: type === 'employment_contract' ? 'umowa o pracę (lista płac)' : 'umowa zlecenie (lista płac)',
      })
    }
  }

  // 2) rachunki do umów zlecenia z list obecności wystawione w miesiącu
  const monthsRes = await allRows(
    supabase
      .from('attendance_months')
      .select('period, issue_date, rows')
      .eq('company_id', companyId)
      .gte('issue_date', from)
      .lt('issue_date', to),
  )
  assertRead('listy obecności', monthsRes)
  const months = monthsRes.data
  const rows = (months ?? []).flatMap(mo =>
    (Array.isArray(mo.rows) ? mo.rows : []).map(r => ({
      period: String(mo.period),
      issue: String(mo.issue_date),
      row: monthRowSchema.safeParse(r),
    })),
  )
  const workerIds = [...new Set(rows.filter(r => r.row.success).map(r => r.row.data!.worker_id))]
  if (workerIds.length) {
    const workersRes = await rowsIn(workerIds, part => supabase.from('attendance_workers').select('*').in('id', part))
    assertRead('osoby z list obecności', workersRes)
    const workers = workersRes.data
    const wBy = new Map((workers ?? []).map(w => [String(w.id), w as Worker]))
    for (const r of rows) {
      if (!r.row.success) continue
      const w = wBy.get(r.row.data.worker_id)
      if (!w) continue
      // ta sama osoba jest już na liście rachunków z wypłatą w tym miesiącu
      if (civilOnLists.has(nameKey(`${w.first_name ?? ''} ${w.last_name ?? ''}`))) continue
      const { bill } = computeRow(r.period, r.row.data, w, r.issue)
      if (!(bill.gross > 0)) continue
      if ((w.contract_type ?? 'civil_law') === 'civil_law' || w.contract_type === 'task_order')
        billsPit = round2(billsPit + (Number(bill.advance) || 0))
      if ((w.contract_type ?? 'civil_law') !== 'civil_law') continue
      // student / uczeń do 26 lat nie podlega ubezpieczeniom – nie ma go w RCA
      if (w.student && bill.under26 && bill.zus === 0) continue
      raws.push({
        lastName: w.last_name ?? '',
        firstName: w.first_name ?? '',
        ...zusOf(w, month),
        kind: 'civil',
        base: bill.gross,
        sickness: !!w.sickness_insurance,
        // inny tytuł do ubezpieczeń (etat, własna firma): tylko zdrowotna
        healthOnly: !!w.other_title,
        storedInsured: bill.zus,
        ppkPayer: 0,
        source: `umowa zlecenie (rachunek za ${r.period.slice(5, 7)}.${r.period.slice(0, 4)})`,
      })
    }
  }

  // 3) jedna pozycja RCA na osobę i kod tytułu
  const groups = new Map<string, Raw[]>()
  for (const r of raws) {
    const title = r.kind === 'employee' ? EMPLOYEE_TITLE : CIVIL_TITLE
    const key = r.pesel
      ? personKey({ pesel: r.pesel, idType: r.idType, titleCode: title })
      : `${r.lastName}|${r.firstName}|${title}`
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  const persons: RcaPerson[] = []
  const capped = new Set<string>()
  for (const g of groups.values()) {
    const f = g[0]
    const base = round2(g.reduce((a, x) => a + x.base, 0))
    const overCap = round2(g.reduce((a, x) => a + (x.overCap ?? 0), 0))
    const c = workerContributions({
      kind: f.kind,
      base,
      pensionBase: base - overCap,
      sickness: g.some(x => x.sickness),
      healthOnly: g.every(x => x.healthOnly),
      accidentRatePct: opts.accidentRatePct,
      minWage: opts.minWage,
      sicknessCap: voluntarySicknessCap(Number(month.slice(0, 4))),
      monthlyBase: monthlyBase(g),
      fpExempt: (f.idType === 'P' && fpExemptByAge(f.pesel, month)) || g.some(x => x.fpRelief),
    })
    const stored = g.every(x => x.storedInsured !== null)
      ? round2(g.reduce((a, x) => a + (x.storedInsured ?? 0), 0))
      : null
    const insured = round2(c.ub.emerytalna + c.ub.rentowa + c.ub.chorobowa)
    if (stored !== null && Math.abs(stored - insured) > 1)
      warnings.push(
        `${f.firstName} ${f.lastName}: składki pobrane z wynagrodzenia (${stored.toFixed(2)} zł) różnią się od wyliczonych do RCA (${insured.toFixed(2)} zł) – sprawdź listę płac.`,
      )
    // Zdrowotna obniżona do wysokości zaliczki na podatek (niskie zarobki): kwota pobrana na liście płac
    if (g.some(x => x.healthCapped)) {
      c.health = round2(g.reduce((a, x) => a + (x.storedHealth ?? 0), 0))
      capped.add(g[0].pesel || `${f.lastName}|${f.firstName}`)
    }
    persons.push({
      lastName: f.lastName,
      firstName: f.firstName,
      pesel: f.pesel,
      idType: f.idType,
      pensionDigit: f.pensionDigit,
      disabilityDigit: f.disabilityDigit,
      fpRelief: g.some(x => x.fpRelief) || undefined,
      titleCode: f.kind === 'employee' ? EMPLOYEE_TITLE : CIVIL_TITLE,
      workTime: f.workTime,
      overAnnualCap: (overCap > 0 && !g.every(x => x.healthOnly)) || undefined,
      ...c,
      ppkPayer: round2(g.reduce((a, x) => a + x.ppkPayer, 0)) || undefined,
      source: [...new Set(g.map(x => x.source))].join(', '),
    })
  }
  // 4) wynagrodzenie chorobowe wypłacone w miesiącu: bez składek społecznych, ale w podstawie zdrowotnej
  for (const sp of opts.sickPay ?? []) {
    if (!(sp.amount > 0)) continue
    const key = sp.pesel ? personKey({ pesel: sp.pesel, titleCode: EMPLOYEE_TITLE }) : ''
    const p = persons.find(
      x =>
        x.titleCode === EMPLOYEE_TITLE &&
        (key ? personKey(x) === key : x.lastName === sp.lastName && x.firstName === sp.firstName),
    )
    if (p) {
      p.healthBase = round2(p.healthBase + sp.amount)
      if (!capped.has(p.pesel || `${p.lastName}|${p.firstName}`)) p.health = round2(p.healthBase * 0.09)
      p.sickPay = round2((p.sickPay ?? 0) + sp.amount)
      p.source = `${p.source}, wynagrodzenie chorobowe`
    } else {
      persons.push({
        lastName: sp.lastName,
        firstName: sp.firstName,
        pesel: sp.pesel,
        titleCode: EMPLOYEE_TITLE,
        workTime: { num: 1, den: 1 },
        pensionBase: 0,
        sicknessBase: 0,
        accidentBase: 0,
        ub: { emerytalna: 0, rentowa: 0, chorobowa: 0, wypadkowa: 0 },
        pl: { emerytalna: 0, rentowa: 0, wypadkowa: 0 },
        healthBase: round2(sp.amount),
        health: round2(sp.amount * 0.09),
        fp: 0,
        fgsp: 0,
        sickPay: round2(sp.amount),
        source: 'wynagrodzenie chorobowe (Nieobecności)',
      })
    }
  }
  persons.sort((a, b) => a.lastName.localeCompare(b.lastName, 'pl') || a.firstName.localeCompare(b.firstName, 'pl'))
  return { persons, warnings, billsPit }
}

import type { SupabaseClient } from '@supabase/supabase-js'
import { computeRow } from '@/lib/hr/attendance/compute'
import { monthRowSchema } from '@/lib/hr/attendance/rows'
import type { Worker } from '@/lib/hr/attendance/types'
import type { SickPayRow } from './sickness-data'
import { disabilityDigit, fpReliefActive, pensionDigit, personId } from './person-fields'
import { CIVIL_TITLE, EMPLOYEE_TITLE, fpExemptByAge, personKey, workerContributions, type RcaPerson } from './kedu'

/**
 * Osoby do raportów RCA za miesiąc rozliczenia (składki za miesiąc, w którym wypłacono wynagrodzenie):
 *  - listy płac (Kadry → Płace) z datą wypłaty w tym miesiącu: umowa o pracę (05 kod 0110) i zlecenie (0411),
 *  - rachunki do umów zlecenia z list obecności z datą wystawienia w tym miesiącu.
 * Składki liczone od nowa od przychodu (lista płac trzyma tylko sumy), z ostrzeżeniem, gdy różnią się od zapisanych.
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
  /** wpłata podstawowa pracodawcy do PPK, gdy pracownik oszczędza w PPK (lista płac ma wpłatę pracownika) */
  ppkPayer: number
  source: string
  idType: 'P' | '1' | '2'
  pensionDigit: string
  disabilityDigit: string
  /** ulga w FP i FGŚP w tym miesiącu */
  fpRelief: boolean
}

type ZusFields = { pesel?: string | null; id_doc_type?: string | null; id_doc_number?: string | null; zus_pension_right?: string | null; zus_disability?: string | null; fp_relief?: string | null; fp_relief_until?: string | null }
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
const r2 = (n: number) => Math.round(n * 100) / 100
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return { from: `${month}-01`, to: `${next}-01` }
}

export async function collectRcaPersons(
  supabase: SupabaseClient,
  companyId: string,
  month: string,
  opts: { accidentRatePct: number; minWage: number; sickPay?: SickPayRow[] },
): Promise<{ persons: RcaPerson[]; warnings: string[] }> {
  const { from, to } = monthRange(month)
  const warnings: string[] = []
  const raws: Raw[] = []

  // 1) listy płac z wypłatą w miesiącu
  const { data: lists } = await supabase
    .from('payroll_lists')
    .select('id')
    .eq('company_id', companyId)
    .neq('status', 'draft')
    .gte('payment_date', from)
    .lt('payment_date', to)
  const listIds = (lists ?? []).map(l => String(l.id))
  if (listIds.length) {
    const { data: entries } = await supabase
      .from('payroll_entries')
      .select('employee_id, contract_id, contract_type, civil_law_type, gross_salary, bonuses, other_earnings, zus_employee, zus_ppk')
      .in('payroll_list_id', listIds)
    const empIds = [...new Set((entries ?? []).map(e => String(e.employee_id)))]
    const contractIds = [...new Set((entries ?? []).map(e => e.contract_id).filter(Boolean).map(String))]
    const [{ data: emps }, { data: contracts }] = await Promise.all([
      empIds.length ? supabase.from('employees').select('id, first_name, last_name, pesel, id_doc_type, id_doc_number, zus_pension_right, zus_disability, fp_relief, fp_relief_until').in('id', empIds) : Promise.resolve({ data: [] as Record<string, unknown>[] }),
      contractIds.length
        ? supabase.from('employment_contracts').select('id, hours_per_week').in('id', contractIds)
        : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    ])
    const empBy = new Map((emps ?? []).map(e => [String(e.id), e as Record<string, unknown>]))
    const hoursBy = new Map((contracts ?? []).map(c => [String(c.id), num((c as Record<string, unknown>).hours_per_week)]))
    for (const e of (entries ?? []) as Record<string, unknown>[]) {
      const type = String(e.contract_type ?? '')
      if (type !== 'employment_contract' && type !== 'civil_law') continue
      const clt = String(e.civil_law_type ?? 'full_zus')
      if (type === 'civil_law' && ['no_contributions', 'student', 'self_employed'].includes(clt)) continue
      const emp = empBy.get(String(e.employee_id)) ?? {}
      const base = r2(num(e.gross_salary) + num(e.bonuses) + num(e.other_earnings))
      if (base <= 0) continue
      const stored = num(e.zus_employee)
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
        // przy zleceniu z listy płac: chorobowa, gdy pobrano ok. 13,71% (9,76 + 1,5 + 2,45)
        sickness: type === 'employment_contract' || stored >= base * 0.137 - 0.05,
        healthOnly: type === 'civil_law' && clt === 'healthcare_only',
        workTime,
        storedInsured: stored,
        ppkPayer: num(e.zus_ppk) > 0 ? r2(base * PPK_PAYER_RATE) : 0,
        source: type === 'employment_contract' ? 'umowa o pracę (lista płac)' : 'umowa zlecenie (lista płac)',
      })
    }
  }

  // 2) rachunki do umów zlecenia z list obecności wystawione w miesiącu
  const { data: months } = await supabase
    .from('attendance_months')
    .select('period, issue_date, rows')
    .eq('company_id', companyId)
    .gte('issue_date', from)
    .lt('issue_date', to)
  const rows = (months ?? []).flatMap(mo =>
    (Array.isArray(mo.rows) ? mo.rows : []).map(r => ({ period: String(mo.period), issue: String(mo.issue_date), row: monthRowSchema.safeParse(r) })),
  )
  const workerIds = [...new Set(rows.filter(r => r.row.success).map(r => r.row.data!.worker_id))]
  if (workerIds.length) {
    const { data: workers } = await supabase.from('attendance_workers').select('*').in('id', workerIds)
    const wBy = new Map((workers ?? []).map(w => [String(w.id), w as Worker]))
    for (const r of rows) {
      if (!r.row.success) continue
      const w = wBy.get(r.row.data.worker_id)
      if (!w || (w.contract_type ?? 'civil_law') !== 'civil_law') continue
      const { bill } = computeRow(r.period, r.row.data, w, r.issue)
      if (!(bill.gross > 0)) continue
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
    const key = r.pesel ? personKey({ pesel: r.pesel, idType: r.idType, titleCode: title }) : `${r.lastName}|${r.firstName}|${title}`
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  const persons: RcaPerson[] = []
  for (const g of groups.values()) {
    const f = g[0]
    const base = r2(g.reduce((a, x) => a + x.base, 0))
    const c = workerContributions({
      kind: f.kind,
      base,
      sickness: g.some(x => x.sickness),
      healthOnly: g.every(x => x.healthOnly),
      accidentRatePct: opts.accidentRatePct,
      minWage: opts.minWage,
      fpExempt: (f.idType === 'P' && fpExemptByAge(f.pesel, month)) || g.some(x => x.fpRelief),
    })
    const stored = g.every(x => x.storedInsured !== null) ? r2(g.reduce((a, x) => a + (x.storedInsured ?? 0), 0)) : null
    const insured = r2(c.ub.emerytalna + c.ub.rentowa + c.ub.chorobowa)
    if (stored !== null && Math.abs(stored - insured) > 1)
      warnings.push(`${f.firstName} ${f.lastName}: składki pobrane z wynagrodzenia (${stored.toFixed(2)} zł) różnią się od wyliczonych do RCA (${insured.toFixed(2)} zł) – sprawdź listę płac.`)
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
      ...c,
      ppkPayer: r2(g.reduce((a, x) => a + x.ppkPayer, 0)) || undefined,
      source: [...new Set(g.map(x => x.source))].join(', '),
    })
  }
  // 4) wynagrodzenie chorobowe wypłacone w miesiącu: bez składek społecznych, ale w podstawie zdrowotnej
  for (const sp of opts.sickPay ?? []) {
    if (!(sp.amount > 0)) continue
    const key = sp.pesel ? personKey({ pesel: sp.pesel, titleCode: EMPLOYEE_TITLE }) : ''
    const p = persons.find(x => x.titleCode === EMPLOYEE_TITLE && (key ? personKey(x) === key : x.lastName === sp.lastName && x.firstName === sp.firstName))
    if (p) {
      p.healthBase = r2(p.healthBase + sp.amount)
      p.health = r2(p.healthBase * 0.09)
      p.sickPay = r2((p.sickPay ?? 0) + sp.amount)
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
        healthBase: r2(sp.amount),
        health: r2(sp.amount * 0.09),
        fp: 0,
        fgsp: 0,
        sickPay: r2(sp.amount),
        source: 'wynagrodzenie chorobowe (Nieobecności)',
      })
    }
  }
  persons.sort((a, b) => a.lastName.localeCompare(b.lastName, 'pl') || a.firstName.localeCompare(b.firstName, 'pl'))
  return { persons, warnings }
}

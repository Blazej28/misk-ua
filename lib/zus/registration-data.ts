import type { SupabaseClient } from '@supabase/supabase-js'
import { isUnder26 } from '@/lib/hr/attendance/bill'
import { countryByCode } from '@/lib/hr/legalization/data'
import { birthDateFromPesel } from '@/lib/hr/pesel'
import { CIVIL_TITLE, EMPLOYEE_TITLE } from './kedu'
import { disabilityDigit, pensionDigit, personId } from './person-fields'
import { parseAddress, registrationDeadline, type RegistrationPerson } from './registration'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

/**
 * Osoby do zgłoszenia (ZUA) i wyrejestrowania (ZWUA) w miesiącu, z Kadr:
 *  - zleceniobiorcy (lista obecności): początek / koniec umowy zlecenia w miesiącu; student do 26 lat pomijany,
 *  - pracownicy: data zatrudnienia albo koniec / rozwiązanie umowy o pracę w miesiącu.
 */
export interface RegistrationItem {
  key: string
  kind: 'zua' | 'zwua' | 'zza'
  /** ZUA / ZZA: data powstania obowiązku; ZWUA: ostatni dzień umowy */
  date: string
  deadline: string
  person: RegistrationPerson
  source: string
}

function monthRange(month: string) {
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return { from: `${month}-01`, to: `${next}-01` }
}
const inMonth = (d: unknown, r: { from: string; to: string }) =>
  typeof d === 'string' && d.slice(0, 10) >= r.from && d.slice(0, 10) < r.to
const citizenship = (code: unknown) => {
  const c = typeof code === 'string' ? code.toUpperCase() : ''
  if (!c || c === 'PL' || c === 'XX') return null
  return countryByCode(c)?.name ?? null
}

export async function collectRegistrations(
  supabase: SupabaseClient,
  companyId: string,
  month: string,
): Promise<RegistrationItem[]> {
  const r = monthRange(month)
  const items: RegistrationItem[] = []

  const [{ data: workers }, { data: employees }, { data: contracts }] = await Promise.all([
    allRows(
      supabase
        .from('attendance_workers')
        .select(
          'id, first_name, last_name, pesel, birth_date, address, phone, citizenship, contract_type, contract_start, contract_end, student, sickness_insurance, other_title, id_doc_type, id_doc_number, zus_pension_right, zus_disability',
        )
        .eq('company_id', companyId),
    ),
    supabase
      .from('employees')
      .select(
        'id, first_name, last_name, pesel, birth_date, street_address, city, postal_code, phone, contract_type, hire_date, id_doc_type, id_doc_number, zus_pension_right, zus_disability',
      )
      .eq('company_id', companyId),
    supabase
      .from('employment_contracts')
      .select('employee_id, contract_type, end_date, termination_date')
      .eq('company_id', companyId),
  ])

  for (const w of (workers ?? []) as Record<string, unknown>[]) {
    if (((w.contract_type as string) ?? 'civil_law') !== 'civil_law') continue
    const pesel = String(w.pesel ?? '')
    const id = personId(w as { pesel?: string; id_doc_type?: string; id_doc_number?: string })
    const person: RegistrationPerson = {
      pesel: id?.number ?? pesel,
      idType: id?.type ?? 'P',
      pensionDigit: pensionDigit(w.zus_pension_right),
      disabilityDigit: disabilityDigit(w.zus_disability),
      lastName: String(w.last_name ?? ''),
      firstName: String(w.first_name ?? ''),
      birthDate: (w.birth_date as string) ?? (pesel ? birthDateFromPesel(pesel) : null),
      citizenship: citizenship(w.citizenship),
      titleCode: CIVIL_TITLE,
      address: parseAddress(w.address as string),
      voluntarySickness: !!w.sickness_insurance,
    }
    if (person.address && w.phone) person.address.phone = String(w.phone)
    const start = w.contract_start as string | null
    if (inMonth(start, r) && !(w.student && isUnder26(person.birthDate, start!)))
      items.push(
        w.other_title
          ? {
              key: `worker:${w.id}:zza:${start}`,
              kind: 'zza',
              date: start!,
              deadline: registrationDeadline(start!),
              person,
              source: 'umowa zlecenie – inny tytuł, tylko zdrowotna',
            }
          : {
              key: `worker:${w.id}:zua:${start}`,
              kind: 'zua',
              date: start!,
              deadline: registrationDeadline(start!),
              person,
              source: 'umowa zlecenie',
            },
      )
    const end = w.contract_end as string | null
    if (inMonth(end, r) && !(w.student && isUnder26(person.birthDate, end!)))
      items.push({
        key: `worker:${w.id}:zwua:${end}`,
        kind: 'zwua',
        date: end!,
        deadline: registrationDeadline(end!),
        person,
        source: 'umowa zlecenie',
      })
  }

  const endBy = new Map<string, string>()
  for (const c of (contracts ?? []) as Record<string, unknown>[]) {
    if (c.contract_type && c.contract_type !== 'employment_contract') continue
    const end = (c.termination_date as string) || (c.end_date as string)
    if (inMonth(end, r)) endBy.set(String(c.employee_id), end.slice(0, 10))
  }
  for (const e of (employees ?? []) as Record<string, unknown>[]) {
    const type = (e.contract_type as string) ?? 'employment_contract'
    if (type !== 'employment_contract' && type !== 'civil_law') continue
    const pesel = String(e.pesel ?? '')
    const id = personId(e as { pesel?: string; id_doc_type?: string; id_doc_number?: string })
    const person: RegistrationPerson = {
      pesel: id?.number ?? pesel,
      idType: id?.type ?? 'P',
      pensionDigit: pensionDigit(e.zus_pension_right),
      disabilityDigit: disabilityDigit(e.zus_disability),
      lastName: String(e.last_name ?? ''),
      firstName: String(e.first_name ?? ''),
      birthDate: (e.birth_date as string) ?? (pesel ? birthDateFromPesel(pesel) : null),
      titleCode: type === 'employment_contract' ? EMPLOYEE_TITLE : CIVIL_TITLE,
      address: e.city
        ? {
            ...parseAddress(`${e.city}, ${e.street_address ?? ''}`),
            postalCode: String(e.postal_code ?? '').replace(/\D/g, '') || null,
            phone: (e.phone as string) ?? null,
          }
        : null,
    }
    const label = type === 'employment_contract' ? 'umowa o pracę' : 'umowa zlecenie'
    const hire = e.hire_date as string | null
    if (inMonth(hire, r))
      items.push({
        key: `employee:${e.id}:zua:${hire!.slice(0, 10)}`,
        kind: 'zua',
        date: hire!.slice(0, 10),
        deadline: registrationDeadline(hire!.slice(0, 10)),
        person,
        source: label,
      })
    const end = endBy.get(String(e.id))
    if (end)
      items.push({
        key: `employee:${e.id}:zwua:${end}`,
        kind: 'zwua',
        date: end,
        deadline: registrationDeadline(end),
        person,
        source: label,
      })
  }

  return items.sort((a, b) => a.date.localeCompare(b.date) || a.person.lastName.localeCompare(b.person.lastName, 'pl'))
}

/** Ile zgłoszeń ZUA / ZZA / ZWUA czeka na pobranie (w podanych miesiącach), na firmę – do kafelków i listy ZUS klientów. */
export async function pendingRegistrations(
  supabase: SupabaseClient,
  companyIds: string[],
  months: string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (!companyIds.length) return out
  for (const month of months) {
    const r = monthRange(month)
    const [aw, em, ec, regs] = await Promise.all([
      rowsIn(companyIds, part =>
        supabase
          .from('attendance_workers')
          .select('company_id')
          .in('company_id', part)
          .or(
            `and(contract_start.gte.${r.from},contract_start.lt.${r.to}),and(contract_end.gte.${r.from},contract_end.lt.${r.to})`,
          ),
      ),
      rowsIn(companyIds, part =>
        supabase
          .from('employees')
          .select('company_id')
          .in('company_id', part)
          .gte('hire_date', r.from)
          .lt('hire_date', r.to),
      ),
      rowsIn(companyIds, part =>
        supabase
          .from('employment_contracts')
          .select('company_id')
          .in('company_id', part)
          .or(
            `and(end_date.gte.${r.from},end_date.lt.${r.to}),and(termination_date.gte.${r.from},termination_date.lt.${r.to})`,
          ),
      ),
      rowsIn(companyIds, part =>
        supabase
          .from('zus_registrations')
          .select('person_key, kind, event_date')
          .in('company_id', part)
          .gte('event_date', r.from)
          .lt('event_date', r.to),
      ),
    ])
    const failed = [aw, em, ec, regs].find(r => r.error)?.error
    if (failed) throw new Error(failed.message)
    const candidates = [
      ...new Set([...(aw.data ?? []), ...(em.data ?? []), ...(ec.data ?? [])].map(x => String(x.company_id))),
    ]
    const done = new Set(
      ((regs.data ?? []) as { person_key: string; kind: string; event_date: string }[]).map(
        x => `${x.person_key}:${x.kind}:${x.event_date}`,
      ),
    )
    for (const id of candidates) {
      const items = await collectRegistrations(supabase, id, month).catch(() => [] as RegistrationItem[])
      const n = items.filter(it => !done.has(it.key)).length
      if (n) out.set(id, (out.get(id) ?? 0) + n)
    }
  }
  return out
}

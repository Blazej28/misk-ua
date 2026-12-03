import type { SupabaseClient } from '@supabase/supabase-js'
import { isUnder26 } from '@/lib/hr/attendance/bill'
import { countryByCode } from '@/lib/hr/legalization/data'
import { birthDateFromPesel } from '@/lib/hr/pesel'
import { CIVIL_TITLE, EMPLOYEE_TITLE } from './kedu'
import { parseAddress, registrationDeadline, type RegistrationPerson } from './registration'

/**
 * Osoby do zgłoszenia (ZUA) i wyrejestrowania (ZWUA) w miesiącu, z Kadr:
 *  - zleceniobiorcy (lista obecności): początek / koniec umowy zlecenia w miesiącu; student do 26 lat pomijany,
 *  - pracownicy: data zatrudnienia albo koniec / rozwiązanie umowy o pracę w miesiącu.
 */
export interface RegistrationItem {
  key: string
  kind: 'zua' | 'zwua'
  /** ZUA: data powstania obowiązku; ZWUA: ostatni dzień umowy */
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
const inMonth = (d: unknown, r: { from: string; to: string }) => typeof d === 'string' && d.slice(0, 10) >= r.from && d.slice(0, 10) < r.to
const citizenship = (code: unknown) => {
  const c = typeof code === 'string' ? code.toUpperCase() : ''
  if (!c || c === 'PL' || c === 'XX') return null
  return countryByCode(c)?.name ?? null
}

export async function collectRegistrations(supabase: SupabaseClient, companyId: string, month: string): Promise<RegistrationItem[]> {
  const r = monthRange(month)
  const items: RegistrationItem[] = []

  const [{ data: workers }, { data: employees }, { data: contracts }] = await Promise.all([
    supabase.from('attendance_workers').select('id, first_name, last_name, pesel, birth_date, address, phone, citizenship, contract_type, contract_start, contract_end, student, sickness_insurance').eq('company_id', companyId),
    supabase.from('employees').select('id, first_name, last_name, pesel, birth_date, street_address, city, postal_code, phone, contract_type, hire_date').eq('company_id', companyId),
    supabase.from('employment_contracts').select('employee_id, contract_type, end_date, termination_date').eq('company_id', companyId),
  ])

  for (const w of (workers ?? []) as Record<string, unknown>[]) {
    if (((w.contract_type as string) ?? 'civil_law') !== 'civil_law') continue
    const pesel = String(w.pesel ?? '')
    const person: RegistrationPerson = {
      pesel,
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
      items.push({ key: `worker:${w.id}:zua:${start}`, kind: 'zua', date: start!, deadline: registrationDeadline(start!), person, source: 'umowa zlecenie' })
    const end = w.contract_end as string | null
    if (inMonth(end, r) && !(w.student && isUnder26(person.birthDate, end!)))
      items.push({ key: `worker:${w.id}:zwua:${end}`, kind: 'zwua', date: end!, deadline: registrationDeadline(end!), person, source: 'umowa zlecenie' })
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
    const person: RegistrationPerson = {
      pesel,
      lastName: String(e.last_name ?? ''),
      firstName: String(e.first_name ?? ''),
      birthDate: (e.birth_date as string) ?? (pesel ? birthDateFromPesel(pesel) : null),
      titleCode: type === 'employment_contract' ? EMPLOYEE_TITLE : CIVIL_TITLE,
      address: e.city
        ? { ...parseAddress(`${e.city}, ${e.street_address ?? ''}`), postalCode: String(e.postal_code ?? '').replace(/\D/g, '') || null, phone: (e.phone as string) ?? null }
        : null,
    }
    const label = type === 'employment_contract' ? 'umowa o pracę' : 'umowa zlecenie'
    const hire = e.hire_date as string | null
    if (inMonth(hire, r)) items.push({ key: `employee:${e.id}:zua:${hire!.slice(0, 10)}`, kind: 'zua', date: hire!.slice(0, 10), deadline: registrationDeadline(hire!.slice(0, 10)), person, source: label })
    const end = endBy.get(String(e.id))
    if (end) items.push({ key: `employee:${e.id}:zwua:${end}`, kind: 'zwua', date: end, deadline: registrationDeadline(end), person, source: label })
  }

  return items.sort((a, b) => a.date.localeCompare(b.date) || a.person.lastName.localeCompare(b.person.lastName, 'pl'))
}

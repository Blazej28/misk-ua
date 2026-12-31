import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizePhone } from '@/lib/phone'
import { todayInPoland } from './today'
import { A1_APPLIES, COUNTRY_NAMES, SELF, declarationRequired, hostRule } from './posting-texts'
import { phoneTail, postingFiles, relevantPostings, workerView } from './self-core'
import type { PostingRow } from './core'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Pracownik pyta o swój wyjazd („gdzie moje A1, do kiedy?”) – z WhatsAppa (numer z kartoteki pracownika,
 * także bez konta w aplikacji) albo w czacie MiSKI (konto dopasowane po numerze telefonu albo imieniu i nazwisku).
 * Pracownik widzi wyłącznie własne delegowania.
 */
export const POSTING_SELF_COLUMNS =
  'id, company_id, worker_id, person_name, host_country, kind, sector, start_date, end_date, a1_status, a1_number, a1_valid_from, a1_valid_until, declaration_status, declaration_ref, contact_name, contact_phone, files'

type Row = PostingRow & {
  company_id: string
  person_name: string
  sector: string | null
  a1_number: string | null
  declaration_ref: string | null
  contact_name: string | null
  contact_phone: string | null
  files: unknown
}

export interface WorkerRef {
  id: string
  company_id: string
  name: string
}

/** Pracownicy (Listy obecności → Pracownicy) z tym numerem telefonu, we wszystkich firmach. */
export async function workersByPhone(supabase: SupabaseClient, phone: string): Promise<WorkerRef[]> {
  const e164 = normalizePhone(phone)
  if (!e164) return []
  const tail = phoneTail(e164)
  if (tail.length < 7) return []
  // numer w kartotece bywa zapisany ze spacjami – zawężamy po dwóch ostatnich cyfrach, porównujemy cyframi
  const { data } = await allRows(
    supabase
      .from('attendance_workers')
      .select('id, company_id, first_name, last_name, phone')
      .ilike('phone', `%${tail.slice(-2)}`)
      .is('archived_at', null),
  )
  return (data ?? [])
    .filter(w => phoneTail(w.phone as string) === tail)
    .map(w => ({
      id: w.id as string,
      company_id: w.company_id as string,
      name: `${w.first_name} ${w.last_name}`.trim(),
    }))
}

/** Pracownik z kartoteki firmy, który odpowiada kontu (numer telefonu konta, potem imię i nazwisko). */
export async function workerForUser(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
): Promise<WorkerRef | null> {
  const { data: u } = await supabase.from('users').select('name, phone').eq('id', userId).maybeSingle()
  if (u?.phone) {
    const byPhone = (await workersByPhone(supabase, u.phone as string)).find(w => w.company_id === companyId)
    if (byPhone) return byPhone
  }
  const name = String(u?.name ?? '').trim()
  if (!name) return null
  const parts = name.split(/\s+/)
  if (parts.length < 2) return null
  const { data } = await supabase
    .from('attendance_workers')
    .select('id, company_id, first_name, last_name')
    .eq('company_id', companyId)
    .is('archived_at', null)
    .ilike('last_name', parts[parts.length - 1])
    .limit(5)
  const hit = (data ?? []).filter(w => String(w.first_name).toLowerCase() === parts[0].toLowerCase())
  return hit.length === 1
    ? { id: hit[0].id as string, company_id: companyId, name: `${hit[0].first_name} ${hit[0].last_name}` }
    : null
}

/** Delegowania tych pracowników, które warto pokazać (trwające, zaplanowane albo świeżo zakończone). */
export async function postingsOfWorkers(supabase: SupabaseClient, workerIds: string[], today = todayInPoland()) {
  if (!workerIds.length) return []
  const { data } = await supabase
    .from('hr_postings')
    .select(POSTING_SELF_COLUMNS)
    .in('worker_id', workerIds)
    .order('start_date', { ascending: true })
    .limit(50)
  return relevantPostings((data ?? []) as unknown as Row[], today)
}

/** Odpowiedź dla pracownika o jego delegowaniach (tekst w języku wersji). */
export function answerForWorker(list: Row[], companyName: string, today = todayInPoland()): string {
  if (!list.length) return SELF.none(companyName)
  const out: string[] = [SELF.header(companyName)]
  for (const p of list) {
    const rule = hostRule(p.host_country)
    const required = declarationRequired(rule, p.sector)
    const v = workerView(p, today, required, A1_APPLIES)
    const country = COUNTRY_NAMES[p.host_country] ?? rule.name
    out.push(
      '',
      SELF.trip({ country, start: p.start_date, end: p.end_date, phase: v.phase, days: Math.max(0, v.daysToStart) }),
    )
    const a1 =
      v.a1 === 'issued'
        ? SELF.a1.issued(p.a1_number, p.a1_valid_until ?? null)
        : v.a1 === 'short'
          ? SELF.a1.short(p.a1_number, p.a1_valid_until ?? null)
          : v.a1 === 'expired'
            ? SELF.a1.expired(p.a1_valid_until ?? null)
            : SELF.a1[v.a1]
    if (a1) out.push(a1)
    if (v.declaration === 'submitted') out.push(SELF.declaration.submitted(rule.declaration, p.declaration_ref))
    else if (v.declaration === 'missing') out.push(SELF.declaration.missing(rule.declaration))
    if (v.phase !== 'ended') {
      const carry = SELF.carry(rule.onSite)
      if (carry) out.push(carry)
      const contact = SELF.contact(p.contact_name, p.contact_phone)
      if (contact) out.push(contact)
      if (postingFiles(p.files).some(f => f.kind === 'a1') && (v.a1 === 'issued' || v.a1 === 'short'))
        out.push(SELF.hasFile)
    }
  }
  return out.join('\n')
}

import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/fetch-all'
import type { TimeEvidence } from './billing-spec-core'
import { officeCandidates, resolveOfficeCompany, type Membership } from './office-company-core'

/**
 * Którego biura jest czas pracy przy kliencie (audyt 22.12.2026, BIL-02 i CH-T03). Kolumna office_key w
 * office_time_auto i office_time_entries: firma biura albo '' = nieznane (dane sprzed migracji 488, osoba bez firmy biura).
 */

const rows = <T>(r: { data: unknown; error: { message: string } | null }): T[] => {
  if (r.error) throw new Error(`Czas pracy: ${r.error.message}`)
  return (r.data ?? []) as T[]
}

/**
 * Biuro zapisywane przy nowym czasie: firma biura tej osoby. Gdy osoba nie wybrała jej sama (ma jedną własną firmę),
 * a koszt godziny ustawiło jej inne biuro, to pewnie pracownik z firmą na boku – wtedy '' zamiast zgadywania.
 */
export async function stampOffice(
  userId: string,
  memberships: Membership[],
  requested: string | null,
): Promise<string> {
  const office = resolveOfficeCompany(memberships, requested)
  if (!office) return ''
  if (officeCandidates(memberships).length > 1) return office
  const rates = rows<{ office_key: string }>(
    await createServiceRoleClient().from('office_staff_rates').select('office_key').eq('user_id', userId).limit(1000),
  )
  return rates.some(r => r.office_key !== office && !r.office_key.startsWith('user:')) ? '' : office
}

/**
 * Wiersz tego biura albo bez biura. Filtrujemy tu, a nie w zapytaniu: PostgREST gubi pusty tekst na liście
 * `.in('office_key', ['', …])` i oddaje zero wierszy bez błędu (złapał to test e2e/czas-pracy.spec.ts).
 */
export const ofOffice = (row: { office_key?: string | null }, office: string) =>
  !row.office_key || row.office_key === office

/** Czy wiersz czasu widać w raporcie biura: jego własny albo bez biura; bez firmy biura – też wszystkie własne wiersze osoby. */
export function visibleInOffice(
  row: { office_key?: string | null; user_id?: string },
  office: string | null,
  me: string,
): boolean {
  const key = row.office_key ?? ''
  return !key || key === office || (office === null && row.user_id === me)
}

type Owner = 'ours' | 'other' | 'unknown'

/**
 * Czyj jest czas zapisany bez biura, na potrzeby faktury biura `office` dla klienta `client`:
 *  - ours: osoba jest w firmie biura albo biuro ustawiło jej koszt godziny; także każda księgowa klienta,
 *    którego obsługuje tylko to biuro,
 *  - other: osoba prowadzi inne biuro albo firmę spoza klientów,
 *  - unknown: nie da się rozstrzygnąć (klient dwóch biur, osoba dwóch biur) – nie trafia na fakturę, tylko do informacji.
 */
async function legacyOwners(office: string, client: string, users: string[]): Promise<Map<string, Owner>> {
  if (!users.length) return new Map()
  const db = createServiceRoleClient()
  const ACC = ['accountant', 'accountant_admin']
  const OWN = ['company_owner', 'company_admin']
  const [teamRes, accRes] = await Promise.all([
    db.from('company_users').select('user_id, role').eq('company_id', office).limit(1000),
    db.from('company_users').select('user_id').eq('company_id', client).in('role', ACC).limit(1000),
  ])
  const team = rows<{ user_id: string; role: string }>(teamRes)
  const accountants = rows<{ user_id: string }>(accRes).map(r => r.user_id)
  const heads = [...new Set(team.filter(t => OWN.includes(t.role)).map(t => t.user_id))]
  const people = [...new Set([...users, ...accountants])]
  const [ownRes, clientRes, rateRes] = await Promise.all([
    db.from('company_users').select('user_id, company_id').in('user_id', people).in('role', OWN).limit(1000),
    heads.length
      ? db.from('company_users').select('company_id').in('user_id', heads).in('role', ACC).limit(1000)
      : Promise.resolve({ data: [], error: null }),
    db.from('office_staff_rates').select('office_key, user_id').in('user_id', people).limit(1000),
  ])
  const clients = new Set([office, client, ...rows<{ company_id: string }>(clientRes).map(r => r.company_id)])
  const rates = rows<{ office_key: string; user_id: string }>(rateRes)
  const ourKeys = new Set([office, ...heads.map(h => `user:${h}`)])
  const ours = new Set([
    ...team.map(t => t.user_id),
    ...rates.filter(r => ourKeys.has(r.office_key)).map(r => r.user_id),
  ])
  const ratedElsewhere = new Set(
    rates.filter(r => !ourKeys.has(r.office_key) && !r.office_key.startsWith('user:')).map(r => r.user_id),
  )
  const owners = new Set(
    rows<{ user_id: string; company_id: string }>(ownRes)
      .filter(r => !clients.has(r.company_id))
      .map(r => r.user_id),
  )
  const foreign = (u: string) => !ours.has(u) && (ratedElsewhere.has(u) || owners.has(u))
  const shared = accountants.some(foreign)
  return new Map(
    users.map(u => [
      u,
      ours.has(u) ? (ratedElsewhere.has(u) ? 'unknown' : 'ours') : foreign(u) ? 'other' : shared ? 'unknown' : 'ours',
    ]),
  )
}

export interface OfficeClientTime {
  /** Minuty dodatkowej pracy (telefony, inna praca) i spotkań – podstawa godzin na fakturze. */
  extra: number
  meetings: number
  /** Sekundy z licznika w programie (tylko informacja przy fakturze). */
  autoSeconds: number
  /** Te same sekundy z podziałem na miesiące (RRRR-MM) i osoby – do zatwierdzania godzin do faktury. */
  autoByMonth: Record<string, number>
  autoByUser: Record<string, number>
  /** Wpisy wliczone w extra i meetings – dowód godzin w specyfikacji faktury. */
  entries: TimeEvidence[]
  /** Minuty dodatkowej pracy i spotkań, których nie da się przypisać do biura – nie są w extra ani meetings. */
  unassigned: number
}

export const emptyClientTime = (): OfficeClientTime => ({
  extra: 0,
  meetings: 0,
  autoSeconds: 0,
  autoByMonth: {},
  autoByUser: {},
  entries: [],
  unassigned: 0,
})

/** Czas biura `office` przy kliencie `client` w okresie. Czas innego biura przy wspólnym kliencie się nie liczy. */
export async function officeClientTime(
  office: string,
  client: string,
  from: string,
  to: string,
): Promise<OfficeClientTime> {
  const db = createServiceRoleClient()
  const [allEntries, allAuto] = await Promise.all([
    fetchAll<{
      id: string
      user_id: string
      work_date: string
      minutes: number
      source: string
      office_key: string | null
    }>((a, b) =>
      db
        .from('office_time_entries')
        .select('id, user_id, work_date, minutes, source, office_key')
        .eq('company_id', client)
        .gte('work_date', from)
        .lte('work_date', to)
        .in('source', ['manual', 'phone', 'timer', 'meeting'])
        .order('id')
        .range(a, b),
    ),
    fetchAll<{ user_id: string; work_date: string; seconds: number; office_key: string | null }>((a, b) =>
      db
        .from('office_time_auto')
        .select('user_id, work_date, seconds, office_key')
        .eq('company_id', client)
        .gte('work_date', from)
        .lte('work_date', to)
        .order('work_date')
        .order('user_id')
        .order('office_key')
        .range(a, b),
    ),
  ])
  const entries = allEntries.filter(r => ofOffice(r, office))
  const auto = allAuto.filter(r => ofOffice(r, office))
  const owners = await legacyOwners(office, client, [
    ...new Set([...entries, ...auto].filter(r => !r.office_key).map(r => r.user_id)),
  ])
  const ownerOf = (r: { user_id: string; office_key: string | null }): Owner =>
    r.office_key ? 'ours' : (owners.get(r.user_id) ?? 'unknown')
  const out: OfficeClientTime = emptyClientTime()
  for (const e of entries) {
    const m = Number(e.minutes) || 0
    const who = ownerOf(e)
    if (who === 'unknown') out.unassigned += m
    else if (who === 'ours') {
      const meeting = e.source === 'meeting'
      out[meeting ? 'meetings' : 'extra'] += m
      if (m > 0)
        out.entries.push({
          id: e.id,
          date: e.work_date,
          minutes: m,
          kind: meeting ? 'meeting' : 'extra',
        })
    }
  }
  for (const a of auto) {
    const seconds = Number(a.seconds) || 0
    if (seconds <= 0 || ownerOf(a) !== 'ours') continue
    const month = a.work_date.slice(0, 7)
    out.autoSeconds += seconds
    out.autoByMonth[month] = (out.autoByMonth[month] ?? 0) + seconds
    out.autoByUser[a.user_id] = (out.autoByUser[a.user_id] ?? 0) + seconds
  }
  return out
}

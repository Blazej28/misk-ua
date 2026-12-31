import { loadOnboarding } from '@/lib/onboarding/server'
import { detectIndustry, isIndustry, type IndustryKey } from '@/lib/onboarding/rules'
import type { ModuleReminder } from '@/lib/modules/reminders'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { todayLocal } from '@/lib/vehicle-history/core'
import { DUTIES } from './content'
import {
  buildChecklist,
  daysTo,
  defaultProfile,
  dutyApplies,
  isTrait,
  pkdCodeList,
  progress,
  RENEW_DAYS,
  type DutyMark,
  type DutyProfile,
  type DutyStatus,
} from './core'

/** Profil i odhaczenia ekranu „BHP i obowiązki” (tabele company_duty_*, migracja 507). */

export const DUTIES_PATH = '/client/bhp-i-obowiazki'

interface ProfileRow {
  company_id: string
  industry: string
  staff: number
  traits: string[] | null
}
interface ItemRow {
  company_id: string
  item_key: string
  status: DutyStatus
  valid_until: string | null
}

const toProfile = (r: ProfileRow): DutyProfile | null =>
  isIndustry(r.industry) ? { industry: r.industry, staff: r.staff, traits: (r.traits ?? []).filter(isTrait) } : null

/** Branża na start: z profilu działalności (onboarding), a bez niego z kodów PKD firmy. */
async function guessIndustry(companyId: string): Promise<IndustryKey> {
  const [onboarding, company] = await Promise.all([
    loadOnboarding(companyId).catch(() => null),
    createServiceRoleClient().from('companies').select('pkd_main, pkd_codes').eq('id', companyId).maybeSingle(),
  ])
  const known = onboarding?.row?.analysis?.industry
  if (isIndustry(known)) return known
  const c = company.data as { pkd_main: string | null; pkd_codes: unknown } | null
  return detectIndustry(onboarding?.row?.description ?? '', c?.pkd_main ?? null, pkdCodeList(c?.pkd_codes))
}

export interface DutiesState {
  profile: DutyProfile
  /** false = profil podpowiedziany przez program, nikt go jeszcze nie zapisał. */
  saved: boolean
  marks: Record<string, DutyMark>
}

export async function loadDuties(companyId: string): Promise<DutiesState> {
  const db = createServiceRoleClient()
  const [p, items] = await Promise.all([
    db
      .from('company_duty_profile')
      .select('company_id, industry, staff, traits')
      .eq('company_id', companyId)
      .maybeSingle(),
    db.from('company_duty_items').select('company_id, item_key, status, valid_until').eq('company_id', companyId),
  ])
  if (p.error) throw new Error(p.error.message)
  if (items.error) throw new Error(items.error.message)
  const saved = p.data ? toProfile(p.data as ProfileRow) : null
  return {
    profile: saved ?? defaultProfile(await guessIndustry(companyId)),
    saved: !!saved,
    marks: Object.fromEntries(
      ((items.data ?? []) as ItemRow[]).map(i => [i.item_key, { status: i.status, valid_until: i.valid_until }]),
    ),
  }
}

/** Tyle dni od założenia firmy w programie karta jest na pulpicie; potem o obowiązkach mówi MiSKa na pytanie. */
export const CARD_DAYS = 7

async function isNewCompany(companyId: string): Promise<boolean> {
  const { data, error } = await createServiceRoleClient()
    .from('companies')
    .select('created_at')
    .eq('id', companyId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  const since = Date.parse((data as { created_at: string | null } | null)?.created_at ?? '')
  return Date.now() - since < CARD_DAYS * 86_400_000
}

/** Skrót na Panel klienta: postęp i trzy pierwsze rzeczy do przygotowania; null po pierwszym tygodniu. */
export async function dutiesSummary(companyId: string, today = todayLocal()) {
  if (!(await isNewCompany(companyId))) return null
  const { profile, saved, marks } = await loadDuties(companyId)
  const rows = buildChecklist(DUTIES, profile, marks, today)
  return {
    industry: profile.industry,
    saved,
    ...progress(rows),
    next: rows
      .filter(r => r.bucket === 'todo')
      .slice(0, 3)
      .map(r => r.duty.title),
  }
}

export async function saveDutyProfile(companyId: string, p: DutyProfile, userId: string): Promise<void> {
  const { error } = await createServiceRoleClient()
    .from('company_duty_profile')
    .upsert(
      { company_id: companyId, ...p, updated_by: userId, updated_at: new Date().toISOString() },
      { onConflict: 'company_id' },
    )
  if (error) throw new Error(error.message)
}

/** Odhaczenie punktu; `mark` null = z powrotem do „Do przygotowania”. */
export async function markDuty(companyId: string, item: string, mark: DutyMark | null, userId: string): Promise<void> {
  const table = createServiceRoleClient().from('company_duty_items')
  const { error } = mark
    ? await table.upsert(
        { company_id: companyId, item_key: item, ...mark, updated_by: userId, updated_at: new Date().toISOString() },
        { onConflict: 'company_id,item_key' },
      )
    : await table.delete().eq('company_id', companyId).eq('item_key', item)
  if (error) throw new Error(error.message)
}

const plDate = (iso: string) => iso.split('-').reverse().join('.')

/** Przypomnienia w dzwonku: 30 i 7 dni przed końcem ważności punktu z „Mam”. */
export async function dutyReminders(today: string): Promise<ModuleReminder[]> {
  const db = createServiceRoleClient()
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + RENEW_DAYS * 86_400_000).toISOString().slice(0, 10)
  const { data: items, error } = await allRows<ItemRow>(
    db
      .from('company_duty_items')
      .select('company_id, item_key, status, valid_until')
      .eq('status', 'have')
      .gte('valid_until', today)
      .lte('valid_until', until)
      .order('company_id'),
    { key: 'item_key' },
  )
  if (error) throw new Error(error.message)
  const ids = [...new Set((items ?? []).map(i => i.company_id))]
  const { data: profiles, error: e } = await rowsIn<string, ProfileRow>(
    ids,
    part => db.from('company_duty_profile').select('company_id, industry, staff, traits').in('company_id', part),
    { key: 'company_id' },
  )
  if (e) throw new Error(e.message)
  const byCompany = new Map((profiles ?? []).map(p => [p.company_id, toProfile(p)]))
  return (items ?? []).flatMap(i => {
    const duty = DUTIES.find(d => d.id === i.item_key)
    const profile = byCompany.get(i.company_id)
    if (!duty || !i.valid_until || (profile && !dutyApplies(duty, profile))) return []
    const days = daysTo(i.valid_until, today)
    return [
      {
        company_id: i.company_id,
        key: `duty:${i.company_id}:${i.item_key}:${i.valid_until}:${days <= 7 ? 'week' : 'month'}`,
        title: `Kończy się ważność: ${duty.title}`,
        body: `Ważne do ${plDate(i.valid_until)}. Odnów i wpisz nową datę na liście „BHP i obowiązki”.`,
        link: DUTIES_PATH,
      },
    ]
  })
}

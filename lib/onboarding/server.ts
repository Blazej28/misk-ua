import { createServiceRoleClient } from '@/lib/supabase/server'
import type { ChatTurn } from './ai'
import type { Proposal } from './rules'
import type { Coverage, TopicKey } from './interview'

/** Stan wywiadu: tematy opisane przez klienta i temat ostatniego pytania MiSKi. */
export interface InterviewState {
  coverage: Partial<Coverage>
  topic: TopicKey | null
}

/** Moduły „wkrótce”, które klient zaznaczył („Chcę ten moduł”), i potrzeby wpisane własnymi słowami. */
export interface ModuleWishes {
  keys: string[]
  other: string | null
  at: string
}

export interface OnboardingRow {
  company_id: string
  required: boolean
  status: 'pending' | 'in_progress' | 'completed'
  company_confirmed_at: string | null
  description: string | null
  conversation: ChatTurn[]
  analysis: Proposal['analysis'] | null
  suggested_modules: Proposal | null
  chosen_modules: Record<string, boolean> | null
  shortcuts: unknown
  interview?: InterviewState | null
  module_wishes?: ModuleWishes | null
  /** Kod КВЕД основної діяльності wpisany w onboardingu (UA nie pobiera kodów z rejestru automatycznie). */
  activity_code?: string | null
  suggestion_dismissed_at: string | null
  completed_at: string | null
  completed_by: string | null
  modules_changed_at: string | null
  modules_changed_by: string | null
  created_at: string
  updated_at: string
}

const missingTable = (msg: string) => /company_onboarding|schema cache|does not exist/i.test(msg)

/** Nowa firma z rejestracji: onboarding obowiązkowy. Nigdy nie rzuca (rejestracja musi przejść). */
export async function markOnboardingRequired(companyId: string): Promise<void> {
  try {
    await createServiceRoleClient()
      .from('company_onboarding')
      .upsert(
        { company_id: companyId, required: true, status: 'pending' },
        { onConflict: 'company_id', ignoreDuplicates: true },
      )
  } catch (e) {
    console.warn('[onboarding] nie zapisano wymogu onboardingu:', (e as Error).message)
  }
}

/** Wiersz onboardingu; `ready=false`, gdy tabeli jeszcze nie ma (wtedy nic nie blokujemy). */
export async function loadOnboarding(companyId: string): Promise<{ ready: boolean; row: OnboardingRow | null }> {
  const { data, error } = await createServiceRoleClient()
    .from('company_onboarding')
    .select('*')
    .eq('company_id', companyId)
    .maybeSingle()
  if (error) {
    if (missingTable(error.message)) return { ready: false, row: null }
    throw new Error(error.message)
  }
  return { ready: true, row: (data as OnboardingRow | null) ?? null }
}

/** Kolumny dodane migracją wywiadu (scripts/182); bez niej onboarding działa jak wcześniej. */
const NEW_COLUMNS = ['interview', 'module_wishes'] as const
const missingColumn = (msg: string) =>
  NEW_COLUMNS.some(c => msg.includes(`'${c}'`) || msg.includes(`"${c}"`) || msg.includes(`.${c}`))

export async function saveOnboarding(companyId: string, patch: Partial<OnboardingRow>): Promise<OnboardingRow> {
  const write = (p: Partial<OnboardingRow>) =>
    createServiceRoleClient()
      .from('company_onboarding')
      .upsert({ company_id: companyId, ...p, updated_at: new Date().toISOString() }, { onConflict: 'company_id' })
      .select('*')
      .single()
  let { data, error } = await write(patch)
  if (error && missingColumn(error.message)) {
    const rest = { ...patch }
    for (const c of NEW_COLUMNS) delete rest[c]
    ;({ data, error } = await write(rest))
  }
  if (error) throw new Error(error.message)
  return data as OnboardingRow
}

/** Po zmianie modułów w Ustawieniach programu: zapis w profilu, kto i kiedy zmienił (nie rzuca). */
export async function noteModulesChanged(
  companyId: string,
  userId: string,
  flags: Record<string, boolean>,
): Promise<void> {
  try {
    await createServiceRoleClient()
      .from('company_onboarding')
      .update({
        chosen_modules: flags,
        modules_changed_at: new Date().toISOString(),
        modules_changed_by: userId,
        updated_at: new Date().toISOString(),
      })
      .eq('company_id', companyId)
  } catch {
    /* profil to tylko zapis informacyjny */
  }
}

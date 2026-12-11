import { createServiceRoleClient } from '@/lib/supabase/server'
import { moduleFlags, moduleLabel, type ModuleFlags, type ModuleKey } from '@/lib/modules'
import { cleanScopeOn, type ScopeKey } from '@/lib/tax-forms'

/**
 * Moduły włączone w firmie. Gdy kolumny jeszcze nie ma (przed migracją 040) albo zapytanie
 * się nie uda, wszystko jest włączone – wyłączenie modułu nigdy nie może zablokować firmy przez błąd.
 */
export async function getCompanyModules(companyId: string): Promise<ModuleFlags> {
  try {
    const supabase = createServiceRoleClient()
    const { data, error } = await supabase
      .from('companies')
      .select('disabled_modules')
      .eq('id', companyId)
      .maybeSingle()
    if (error || !data) return moduleFlags([])
    return moduleFlags((data as { disabled_modules?: string[] | null }).disabled_modules)
  } catch {
    return moduleFlags([])
  }
}

/** Czy moduł kaucji gwarancyjnych jest włączony (przy błędzie: tak, jak wszystkie moduły). */
export async function retentionEnabled(companyId: string | null | undefined): Promise<boolean> {
  if (!companyId) return true
  return (await getCompanyModules(companyId)).retention
}

/** Komunikat błędu, gdy moduł jest w firmie wyłączony; null = można działać. */
export async function moduleDisabledMessage(companyId: string, module: ModuleKey): Promise<string | null> {
  const flags = await getCompanyModules(companyId)
  if (flags[module]) return null
  return `Moduł „${moduleLabel(module)}” jest wyłączony w tej firmie. Włączy go właściciel w Ustawieniach programu.`
}

/** Firmy (z podanych), w których moduł jest wyłączony – np. do pominięcia w zadaniach crona. */
export async function companiesWithModuleDisabled(companyIds: string[], module: ModuleKey): Promise<Set<string>> {
  if (companyIds.length === 0) return new Set()
  try {
    const supabase = createServiceRoleClient()
    const { data, error } = await supabase.from('companies').select('id, disabled_modules').in('id', companyIds)
    if (error) return new Set()
    return new Set(
      (data ?? [])
        .filter((c: { disabled_modules?: string[] | null }) => (c.disabled_modules ?? []).includes(module))
        .map((c: { id: string }) => c.id),
    )
  } catch {
    return new Set()
  }
}

/**
 * Działy księgowości włączone ręcznie w Ustawieniach programu („Pokaż w menu”) mimo formy firmy.
 * Gdy kolumny jeszcze nie ma albo zapytanie się nie uda – brak ręcznych włączeń (menu wg formy firmy).
 */
export async function getCompanyScopeOn(companyId: string): Promise<ScopeKey[]> {
  try {
    const supabase = createServiceRoleClient()
    const { data, error } = await supabase
      .from('companies')
      .select('scope_sections_on')
      .eq('id', companyId)
      .maybeSingle()
    if (error || !data) return []
    return cleanScopeOn((data as { scope_sections_on?: string[] | null }).scope_sections_on)
  } catch {
    return []
  }
}

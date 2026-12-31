import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  cleanDisabledModules,
  isSuperAdminOnlyModule,
  MODULE_KEYS,
  moduleFlags,
  moduleLabel,
  type ModuleFlags,
  type ModuleKey,
} from '@/lib/modules'
import { applyTabChanges, cleanHiddenTabs } from '@/lib/modules/tabs'
import { cleanScopeOn, type ScopeKey } from '@/lib/tax-forms'
import { blockedAddons, higherPackageText, syncAddons } from '@/lib/modules/addons-server'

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

/** Lista wyłączonych modułów firmy prosto z bazy (null = błąd albo brak firmy). */
export async function getDisabledModules(companyId: string): Promise<string[] | null> {
  try {
    const { data, error } = await createServiceRoleClient()
      .from('companies')
      .select('disabled_modules')
      .eq('id', companyId)
      .maybeSingle()
    if (error || !data) return null
    return ((data as { disabled_modules?: string[] | null }).disabled_modules ?? []).slice()
  } catch {
    return null
  }
}

export type SetModulesResult =
  { ok: true; modules: ModuleFlags; disabled: ModuleKey[] } | { ok: false; status: number; error: string }

/**
 * Zapis włączonych / wyłączonych modułów – jedno miejsce dla Ustawień programu (PUT /api/company-modules)
 * i MiSKi (narzędzie „moduly” po kliknięciu „Zapisz”). Uprawnienia sprawdza wywołujący (Właściciel albo superadmin).
 *
 * Zmienia tylko podane klucze. Zapis warunkowy (ta sama lista wyłączonych co przy odczycie): dwie zmiany naraz
 * (np. dwa przełączniki albo przełącznik i MiSKa) nie nadpiszą się nawzajem – przy kolizji odczyt i zapis od nowa.
 * Wyłączenie niczego nie kasuje: dane modułu wracają po ponownym włączeniu.
 */
export async function setCompanyModules(
  companyId: string,
  changes: Partial<Record<ModuleKey, boolean>>,
  /** `addonAccepted`: właściciel właśnie zgodził się na opłatę za ten moduł („Zostaję z modułem”). */
  by: { isSuperAdmin: boolean; addonAccepted?: boolean; userId?: string },
): Promise<SetModulesResult> {
  const supabase = createServiceRoleClient()
  // Moduł spoza pakietu po wykorzystanych darmowych miesiącach: najpierw zgoda na opłatę
  if (!by.isSuperAdmin && !by.addonAccepted) {
    const current = await getDisabledModules(companyId)
    const { consent: need, locked } = await blockedAddons(
      companyId,
      (current ?? []).filter((k): k is ModuleKey => changes[k as ModuleKey] === true),
    )
    if (locked.length) return { ok: false, status: 402, error: higherPackageText(locked[0]) }
    if (need.length)
      return {
        ok: false,
        status: 402,
        error: `Darmowe miesiące modułu „${moduleLabel(need[0])}” już były. Włączysz go w Ustawienia → Pakiet MiSK → „Dodatkowe moduły”.`,
      }
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error: readError } = await supabase
      .from('companies')
      .select('disabled_modules')
      .eq('id', companyId)
      .maybeSingle()
    if (readError || !data) {
      const missing = /disabled_modules|schema cache|column/i.test(readError?.message ?? '')
      return {
        ok: false,
        status: 500,
        error: missing
          ? 'Brak kolumny w bazie. Uruchom skrypt scripts/040-moduly-firmy.sql.'
          : 'Nie udało się odczytać ustawień',
      }
    }
    const prev = ((data as { disabled_modules?: string[] | null }).disabled_modules ?? []) as string[]
    const off = new Set(prev)
    for (const k of MODULE_KEYS) {
      const v = changes[k]
      // moduły pilotażowe zmienia tylko superadmin
      if (typeof v !== 'boolean' || (!by.isSuperAdmin && isSuperAdminOnlyModule(k))) continue
      if (v) off.delete(k)
      else off.add(k)
    }
    const disabled = cleanDisabledModules(MODULE_KEYS.filter(k => off.has(k)))
    const { data: saved, error } = await supabase
      .from('companies')
      .update({ disabled_modules: disabled, updated_at: new Date().toISOString() })
      .eq('id', companyId)
      // zapis tylko, gdy nikt w międzyczasie nie zmienił modułów (porównanie całej tablicy)
      .eq('disabled_modules', `{${prev.map(v => `"${v.replace(/["\\]/g, '')}"`).join(',')}}`)
      .select('disabled_modules')
    if (error) {
      const missing = /disabled_modules|schema cache|column/i.test(error.message)
      return {
        ok: false,
        status: 500,
        error: missing
          ? 'Brak kolumny w bazie. Uruchom skrypt scripts/040-moduly-firmy.sql.'
          : 'Nie udało się zapisać ustawień',
      }
    }
    if (saved && saved.length) {
      const stored = ((saved[0] as { disabled_modules?: string[] | null }).disabled_modules ?? []) as string[]
      // Superadmin włącza moduł bez opłaty; wyłączenie zawsze kończy naliczanie
      await syncAddons(
        companyId,
        by.isSuperAdmin ? [] : MODULE_KEYS.filter(k => prev.includes(k) && !stored.includes(k)),
        MODULE_KEYS.filter(k => !prev.includes(k) && stored.includes(k)),
      )
      // Czekające prośby pracowników o te moduły są spełnione (import dynamiczny: powiadomienia nie obciążają każdej trasy)
      const flags = moduleFlags(stored)
      const turnedOn = MODULE_KEYS.filter(k => flags[k] && !moduleFlags(prev)[k])
      if (turnedOn.length) {
        const { settleRequests } = await import('@/lib/modules/requests-server')
        await settleRequests(companyId, turnedOn, by.userId ?? null)
      }
      return { ok: true, modules: flags, disabled: cleanDisabledModules(stored) }
    }
  }
  return { ok: false, status: 409, error: 'Ktoś właśnie zmienia moduły tej firmy. Spróbuj za chwilę.' }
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

/**
 * Moduły ukryte w menu tej osoby w tej firmie (company_users.hidden_modules, migracja 427).
 * Preferencja wizualna: nie odbiera dostępu. Brak kolumny albo błąd = nic nie jest ukryte.
 */
export async function getHiddenModules(companyId: string, userId: string): Promise<ModuleKey[]> {
  try {
    const { data, error } = await createServiceRoleClient()
      .from('company_users')
      .select('hidden_modules')
      .eq('company_id', companyId)
      .eq('user_id', userId)
    if (error) return []
    return cleanDisabledModules(
      ((data ?? []) as { hidden_modules?: string[] | null }[]).flatMap(r => r.hidden_modules ?? []),
    )
  } catch {
    return []
  }
}

/** Ukrywa / pokazuje moduły w menu tej osoby (wszystkie jej wiersze w firmie). Zwraca listę ukrytych po zapisie. */
export async function setHiddenModules(
  companyId: string,
  userId: string,
  changes: Partial<Record<ModuleKey, boolean>>,
): Promise<{ ok: true; hidden: ModuleKey[] } | { ok: false; status: number; error: string }> {
  const hidden = new Set<ModuleKey>(await getHiddenModules(companyId, userId))
  for (const k of MODULE_KEYS) {
    const v = changes[k]
    if (v === true) hidden.add(k)
    else if (v === false) hidden.delete(k)
  }
  const list = cleanDisabledModules([...hidden])
  const { data, error } = await createServiceRoleClient()
    .from('company_users')
    .update({ hidden_modules: list })
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .select('hidden_modules')
  if (error) {
    const missing = /hidden_modules|schema cache|column/i.test(error.message)
    return {
      ok: false,
      status: 500,
      error: missing ? 'Ta funkcja będzie dostępna po aktualizacji bazy.' : 'Nie udało się zapisać',
    }
  }
  if (!data?.length) return { ok: false, status: 403, error: 'Nie jesteś członkiem tej firmy' }
  return { ok: true, hidden: list }
}

export interface HiddenTabs {
  /** Ukryte tylko w menu tej osoby */
  mine: string[]
  /** Ukryte przez Właściciela w menu całej firmy (nie dotyczy księgowej – sprawdza wywołujący) */
  company: string[]
}

type TabsRow = { hidden_tabs?: string[] | null }

/**
 * Pojedyncze zakładki ukryte w menu (migracja 513, lib/modules/tabs.ts). Tylko wygląd menu – ekran i dane zostają.
 * Brak kolumny albo błąd = nic nie jest ukryte.
 */
export async function getHiddenTabs(companyId: string, userId: string): Promise<HiddenTabs> {
  try {
    const db = createServiceRoleClient()
    const [mine, company] = await Promise.all([
      db.from('company_users').select('hidden_tabs').eq('company_id', companyId).eq('user_id', userId),
      db.from('companies').select('hidden_tabs').eq('id', companyId).maybeSingle(),
    ])
    return {
      mine: mine.error ? [] : cleanHiddenTabs(((mine.data ?? []) as TabsRow[]).flatMap(r => r.hidden_tabs ?? [])),
      company: company.error ? [] : cleanHiddenTabs((company.data as TabsRow | null)?.hidden_tabs),
    }
  } catch {
    return { mine: [], company: [] }
  }
}

export type SetTabsResult = { ok: true; hidden: string[] } | { ok: false; status: number; error: string }

const tabsError = (message: string): SetTabsResult => ({
  ok: false,
  status: 500,
  error: /hidden_tabs|schema cache|column/i.test(message)
    ? 'Ta funkcja będzie dostępna po aktualizacji bazy.'
    : 'Nie udało się zapisać',
})

/** Ukrywa (true) / pokazuje (false) zakładki w menu tej osoby w tej firmie. Zwraca listę ukrytych po zapisie. */
export async function setMyHiddenTabs(
  companyId: string,
  userId: string,
  changes: Record<string, boolean>,
): Promise<SetTabsResult> {
  const db = createServiceRoleClient()
  const { data: rows, error: readError } = await db
    .from('company_users')
    .select('hidden_tabs')
    .eq('company_id', companyId)
    .eq('user_id', userId)
  if (readError) return tabsError(readError.message)
  const hidden = applyTabChanges(
    ((rows ?? []) as TabsRow[]).flatMap(r => r.hidden_tabs ?? []),
    changes,
  )
  const { data, error } = await db
    .from('company_users')
    .update({ hidden_tabs: hidden })
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .select('hidden_tabs')
  if (error) return tabsError(error.message)
  if (!data?.length) return { ok: false, status: 403, error: 'Nie jesteś członkiem tej firmy' }
  return { ok: true, hidden }
}

/**
 * Ukrywa / pokazuje zakładki w menu całej firmy. Uprawnienia sprawdza wywołujący (Właściciel albo superadmin).
 * Zapis warunkowy jak w setCompanyModules: dwie zmiany naraz nie nadpiszą się nawzajem.
 */
export async function setCompanyHiddenTabs(
  companyId: string,
  changes: Record<string, boolean>,
): Promise<SetTabsResult> {
  const db = createServiceRoleClient()
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error: readError } = await db
      .from('companies')
      .select('hidden_tabs')
      .eq('id', companyId)
      .maybeSingle()
    if (readError || !data) return tabsError(readError?.message ?? '')
    const prev = (data as TabsRow).hidden_tabs ?? []
    const hidden = applyTabChanges(prev, changes)
    const { data: saved, error } = await db
      .from('companies')
      .update({ hidden_tabs: hidden, updated_at: new Date().toISOString() })
      .eq('id', companyId)
      .eq('hidden_tabs', `{${prev.map(v => `"${v.replace(/["\\]/g, '')}"`).join(',')}}`)
      .select('hidden_tabs')
    if (error) return tabsError(error.message)
    if (saved?.length) return { ok: true, hidden }
  }
  return { ok: false, status: 409, error: 'Ktoś właśnie zmienia menu tej firmy. Spróbuj za chwilę.' }
}

/**
 * Firmy, w których ta osoba schowała u siebie „MiSKa proponuje” (Ustawienia programu → „Mój program”).
 * Preferencja jednej osoby: inni w firmie widzą propozycje dalej. Błąd odczytu = nic nie jest schowane.
 */
export async function proposalsOffFor(userId: string): Promise<Set<string>> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('company_id')
    .eq('user_id', userId)
    .eq('miska_proposals_off', true)
  return new Set(((data ?? []) as { company_id: string }[]).map(r => r.company_id))
}

/** Zapis tej preferencji; `found: false` = osoba nie należy do firmy (np. superadmin). */
export async function setProposalsOff(
  companyId: string,
  userId: string,
  off: boolean,
): Promise<{ found: boolean; error?: string }> {
  const { data, error } = await createServiceRoleClient()
    .from('company_users')
    .update({ miska_proposals_off: off })
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .select('company_id')
  return error ? { found: false, error: error.message } : { found: !!data?.length }
}

export interface CompanyMember {
  user_id: string
  role: string
  permissions: string[] | null
  users: { name: string | null; email: string | null } | null
}

/** Osoby w firmie z rolą i nazwą (prośby o moduły: kto prosi i kogo powiadomić). */
export async function companyMembers(companyId: string): Promise<CompanyMember[]> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('user_id, role, permissions, users:user_id (name, email)')
    .eq('company_id', companyId)
  return (data ?? []) as unknown as CompanyMember[]
}

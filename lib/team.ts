/**
 * Zespół firmy: role, szczegółowe uprawnienia, zaproszenia i prośby o dołączenie.
 * Plik bez zależności serwerowych, używany i w API, i w UI.
 */

import { MODULE_PARENT, moduleLabel, type ModuleKey } from '@/lib/modules'
import { isAccountantHiddenModule } from '@/lib/auth/accountant-hidden'

export const TEAM_ROLES = ['company_owner', 'company_admin', 'accountant', 'hr', 'invoicer', 'viewer', 'employee'] as const
export type TeamRole = (typeof TEAM_ROLES)[number]

/** Role, które można nadać zaproszeniem lub przy akceptacji prośby. */
export const ASSIGNABLE_ROLES = ['company_admin', 'accountant', 'hr', 'invoicer', 'viewer', 'employee'] as const
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number]

export const TEAM_ROLE_LABELS: Record<TeamRole, string> = {
  company_owner: 'Właściciel',
  company_admin: 'Administrator',
  accountant: 'Księgowa',
  hr: 'Kadry',
  invoicer: 'Fakturzysta',
  viewer: 'Tylko podgląd',
  employee: 'Pracownik',
}

export const TEAM_ROLE_HINTS: Record<TeamRole, string> = {
  company_owner: 'Pełny dostęp, może usunąć firmę',
  company_admin: 'Pełny dostęp oprócz usuwania firmy',
  accountant: 'Księgowość firmy, bez zarządzania zespołem',
  hr: 'Kadry i płace: pracownicy, umowy, obecności, urlopy, BHP, płace; godziny z budów',
  invoicer: 'Wystawia faktury, oferty, WZ i zatwierdza protokoły',
  viewer: 'Tylko przegląda dane',
  employee: 'Dodaje dokumenty i faktury kosztowe, widzi tylko to, co sam dodał',
}

export const PERMISSIONS = [
  { key: 'invoices', label: 'Wystawianie faktur sprzedaży' },
  { key: 'protocols', label: 'Protokoły odbioru robót: sporządzanie i wysyłanie (przełącza się na „Moje protokoły”)' },
  { key: 'documents', label: 'Dodawanie faktur kosztowych i dokumentów' },
  { key: 'ksef', label: 'KSeF: pobieranie i wysyłka faktur' },
  { key: 'finance', label: 'Podatki, rozliczenia i JPK' },
  { key: 'fleet', label: 'Polisy, pojazdy i leasingi' },
  { key: 'bank', label: 'Rachunki bankowe i wyciągi' },
  { key: 'reports', label: 'Zestawienia: wydatki, opłacalność projektów, koszty ogólne' },
  { key: 'hr', label: 'Kadry i płace' },
  { key: 'site_workers', label: 'Pracownicy na budowach: godziny, zdjęcia i dziennik budowy' },
  { key: 'cash_reports', label: 'Kasjer: dodawanie raportów z kasy fiskalnej' },
  { key: 'team', label: 'Zapraszanie osób i nadawanie uprawnień' },
] as const
export type Permission = (typeof PERMISSIONS)[number]['key']
export const PERMISSION_KEYS = PERMISSIONS.map(p => p.key) as Permission[]

export const DEFAULT_PERMISSIONS: Record<TeamRole, Permission[]> = {
  company_owner: [...PERMISSION_KEYS],
  // Zestawienia domyślnie widzi tylko Właściciel; innym można je zaznaczyć ręcznie
  company_admin: PERMISSION_KEYS.filter(p => p !== 'reports'),
  // Księgowa nie widzi Pracowników na budowach ani innych modułów właściciela (lib/auth/accountant-hidden.ts)
  accountant: ['invoices', 'documents', 'ksef', 'finance', 'fleet', 'bank', 'hr'],
  // Kadry: cały moduł Kadr i godziny z budów (Pracownicy na budowach → listy obecności); audyt szablonów 10.12.2026
  hr: ['hr', 'site_workers'],
  invoicer: ['invoices', 'ksef'],
  viewer: [],
  employee: ['documents'],
}

/**
 * Rola „Pracownik”: widzi tylko dokumenty i faktury, które sam dodał (documents.uploaded_by,
 * ksef_imported_invoices.submitted_by). Ma najwyżej uprawnienia „documents”, „cash_reports” (Kasjer: dodaje raporty z kasy
 * fiskalnej i widzi tylko raporty, które sam dodał) i „protocols” (sporządza protokoły odbioru robót w panelu „Moje protokoły”).
 * Trasy API domyślnie odmawiają tej roli; wpuszczają ją tylko te, które filtrują dane do własnych (ownOnly).
 */
export const OWN_ONLY_ROLE = 'employee'
const EMPLOYEE_PERMISSIONS: Permission[] = ['documents', 'cash_reports', 'protocols']

export function isOwnOnlyRole(role: string | null | undefined): boolean {
  return role === OWN_ONLY_ROLE
}

export function isTeamRole(v: unknown): v is TeamRole {
  return typeof v === 'string' && (TEAM_ROLES as readonly string[]).includes(v)
}

export function isAssignableRole(v: unknown): v is AssignableRole {
  return typeof v === 'string' && (ASSIGNABLE_ROLES as readonly string[]).includes(v)
}

/** Zostawia tylko znane uprawnienia. */
export function cleanPermissions(v: unknown): Permission[] {
  if (!Array.isArray(v)) return []
  return [...new Set(v.filter((p): p is Permission => (PERMISSION_KEYS as string[]).includes(p as string)))]
}

/** Uprawnienia członka: zapisane albo domyślne dla roli. Właściciel ma zawsze wszystko. */
export function effectivePermissions(role: string, saved?: string[] | null): Permission[] {
  if (role === 'company_owner') return [...PERMISSION_KEYS]
  if (role === OWN_ONLY_ROLE) {
    return Array.isArray(saved) ? cleanPermissions(saved).filter(p => EMPLOYEE_PERMISSIONS.includes(p)) : ['documents']
  }
  if (Array.isArray(saved)) return cleanPermissions(saved)
  return isTeamRole(role) ? DEFAULT_PERMISSIONS[role] : []
}

/**
 * Obszary do PODGLĄDU (menu, pulpit, odczyt w API). Zapis nadal wymaga konkretnego uprawnienia.
 * - 'accounting': cokolwiek z księgowości (faktury, koszty, podatki, dokumenty), bez Kadr
 * - 'invoices': faktury sprzedaży, produkty, magazyn, projekty
 * - 'documents': dokumenty i faktury kosztowe
 * - 'finance': podatki, rozliczenia, JPK
 * - 'fleet': Moje polisy, Pojazdy i Leasingi (osobne pole w Dostępach firmy)
 * - 'bank': rachunki firmy, wyciągi i operacje bankowe (osobne pole, da się je odebrać nawet Administratorowi)
 * - 'reports': Zestawienia (wydatki, opłacalność projektów, koszty ogólne); domyślnie tylko Właściciel,
 *   nie wchodzi w „Tylko podgląd”
 * - 'hr': Kadry
 * - 'site_workers': Pracownicy na budowach (godziny, dziennik budowy) – Właściciel i Administrator zawsze,
 *   inni tylko po zaznaczeniu w Dostępach firmy; Księgowa nigdy (moduł właściciela, lib/auth/accountant-hidden.ts)
 * - 'team': Dostępy firmy (zespół, zaproszenia) – tylko Właściciel i Administrator
 * „Tylko podgląd” widzi całą księgowość, ale nie Kadry. Rola Kadry widzi tylko Kadry.
 * „Pracownik” widzi tylko 'documents', a w nich wyłącznie to, co sam dodał.
 */
export type ViewArea = 'accounting' | 'invoices' | 'documents' | 'finance' | 'fleet' | 'bank' | 'reports' | 'hr' | 'team' | 'site_workers' | 'timesheets'

/** Zespołem firmy (Dostępy firmy) zarządzają tylko Właściciel i Administrator. */
export function isTeamAdminRole(role: string | null | undefined): boolean {
  return role === 'company_owner' || role === 'company_admin'
}

export function canView(role: string | null | undefined, permissions: readonly string[], area: ViewArea): boolean {
  const has = (p: Permission) => permissions.includes(p)
  // Listy godzin: Kadry; brygadzista grupy (nawet Pracownik) dostaje dostęp z serwera (lib/hr/timesheets/server.ts)
  if (area === 'timesheets') return role !== OWN_ONLY_ROLE && has('hr')
  // Pracownik: tylko „Moje dokumenty” (i tam tylko własne)
  if (role === OWN_ONLY_ROLE) return area === 'documents' && has('documents')
  if (area === 'hr') return has('hr')
  if (area === 'reports') return has('reports')
  if (area === 'team') return isTeamAdminRole(role) && has('team')
  if (area === 'site_workers') return role !== 'accountant' && role !== 'accountant_admin' && (isTeamAdminRole(role) || has('site_workers'))
  if (role === 'viewer') return true
  switch (area) {
    case 'accounting':
      return has('invoices') || has('documents') || has('ksef') || has('finance') || has('bank')
    case 'invoices':
      return has('invoices') || has('ksef')
    case 'documents':
      return has('documents') || has('invoices') || has('ksef')
    case 'finance':
      return has('finance')
    case 'fleet':
      return has('fleet')
    case 'bank':
      return has('bank')
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Dostęp do poszczególnych modułów dla jednej osoby (Dostępy firmy → „Zmień uprawnienia” → „Moduły”)
//
// Zapisywany w tej samej kolumnie company_users.permissions (text[]) jako wpisy „module:<klucz>:<poziom>”,
// więc nie wymaga migracji. Brak wpisu = „Wg roli” (jak dotąd: obszar i uprawnienia roli decydują).
// - full: pełny dostęp do modułu, nawet gdy rola nie ma np. „Wystawiania faktur” (trasy z tym modułem nie sprawdzają
//   wtedy obszaru ani uprawnienia),
// - view: tylko podgląd – odczyt działa, zapis (trasy wymagające uprawnienia) dostaje 403,
// - none: brak dostępu – moduł znika z menu, strona i API odmawiają.
// Moduł podrzędny (np. Przetargi w Ofertach) dziedziczy poziom nadrzędnego, chyba że ma własny.
// Właściciel ma zawsze pełny dostęp; Pracownik (ownOnly) i moduły ukryte przed księgową działają jak dotąd.
// ─────────────────────────────────────────────────────────────────────────────

export type ModuleLevel = 'full' | 'view' | 'none'
export const MODULE_LEVELS: ModuleLevel[] = ['full', 'view', 'none']
export const MODULE_LEVEL_LABELS: Record<ModuleLevel | 'role', string> = {
  role: 'Wg roli',
  full: 'Pełny dostęp',
  view: 'Tylko podgląd',
  none: 'Brak dostępu',
}

/**
 * Moduły, które można ustawić osobno dla każdej osoby (kolejność = kolejność w oknie i w zestawieniu).
 * area/write: z czego wynika dostęp „Wg roli” (obszar do podglądu i uprawnienie do zmian).
 * levels: dozwolone poziomy (moduły bez rozdziału odczyt/zapis w API mają tylko „Brak dostępu”).
 */
export const PERSON_MODULES: {
  key: ModuleKey
  label: string
  area: ViewArea
  write: Permission
  levels: ModuleLevel[]
}[] = [
  { key: 'projects', label: 'Projekty, budżety i zakresy', area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'offers', label: 'Oferty i zamówienia', area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'site_protocols', label: 'Protokoły odbioru robót (zatwierdzanie, faktura z protokołu)', area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'wz', label: moduleLabel('wz'), area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'recurring', label: 'Faktury cykliczne', area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'warehouse', label: moduleLabel('warehouse'), area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'tire_storage', label: moduleLabel('tire_storage'), area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'bookings', label: moduleLabel('bookings'), area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'insurance', label: moduleLabel('insurance'), area: 'fleet', write: 'fleet', levels: MODULE_LEVELS },
  { key: 'vehicles', label: moduleLabel('vehicles'), area: 'fleet', write: 'fleet', levels: MODULE_LEVELS },
  { key: 'leases', label: moduleLabel('leases'), area: 'fleet', write: 'fleet', levels: MODULE_LEVELS },
  { key: 'legalization', label: moduleLabel('legalization'), area: 'hr', write: 'hr', levels: MODULE_LEVELS },
  { key: 'wz_received', label: moduleLabel('wz_received'), area: 'documents', write: 'documents', levels: ['none'] },
  { key: 'cash_register', label: moduleLabel('cash_register'), area: 'invoices', write: 'invoices', levels: ['none'] },
  { key: 'si_msk', label: 'MiSKA (asystentka w aplikacji)', area: 'accounting', write: 'invoices', levels: ['none'] },
]
export const PERSON_MODULE_KEYS = PERSON_MODULES.map(m => m.key)

const MODULE_TOKEN = /^module:([a-z_]+):(full|view|none)$/

/** Zapisane poziomy modułów osoby (tylko jawne wpisy). Właściciel – zawsze brak ograniczeń. */
export function moduleLevels(role: string | null | undefined, saved?: readonly string[] | null): Partial<Record<ModuleKey, ModuleLevel>> {
  if (role === 'company_owner' || !Array.isArray(saved)) return {}
  const out: Partial<Record<ModuleKey, ModuleLevel>> = {}
  for (const t of saved) {
    const m = typeof t === 'string' ? MODULE_TOKEN.exec(t) : null
    if (!m) continue
    const def = PERSON_MODULES.find(x => x.key === m[1])
    if (def && def.levels.includes(m[2] as ModuleLevel)) out[def.key] = m[2] as ModuleLevel
  }
  return out
}

/** Poziom modułu z uwzględnieniem modułu nadrzędnego (undefined = wg roli). */
export function moduleLevelFor(levels: Partial<Record<ModuleKey, ModuleLevel>>, module: ModuleKey): ModuleLevel | undefined {
  if (levels[module]) return levels[module]
  const parent = MODULE_PARENT[module]
  return parent ? levels[parent] : undefined
}

/** Wpisy modułów do zapisania (z żądania albo z mapy), tylko znane moduły i dozwolone poziomy. */
export function cleanModuleTokens(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return Object.entries(moduleLevels('x', v.filter((t): t is string => typeof t === 'string'))).map(([k, l]) => `module:${k}:${l}`)
}

export function moduleTokens(levels: Partial<Record<ModuleKey, ModuleLevel>>): string[] {
  return cleanModuleTokens(Object.entries(levels).filter(([, l]) => !!l).map(([k, l]) => `module:${k}:${l}`))
}

/** Uprawnienia + poziomy modułów w jednej liście do zapisu w company_users.permissions. */
export function accessToSave(role: string, v: unknown): string[] {
  const perms = cleanPermissions(v)
  // Pracownik ma dostęp tylko do własnych dokumentów – poziomy modułów go nie dotyczą
  if (role === OWN_ONLY_ROLE) return perms
  return [...perms, ...cleanModuleTokens(v)]
}

/**
 * Faktyczny dostęp osoby do modułu (do zestawienia „Kto ma jaki dostęp” i „Moje dostępy”).
 * Nie uwzględnia wyłączenia modułu w całej firmie – to pokazujemy osobno.
 */
export function effectiveModuleLevel(role: string, permissions: readonly string[], levels: Partial<Record<ModuleKey, ModuleLevel>>, module: ModuleKey): ModuleLevel {
  if (role === 'company_owner') return 'full'
  if (role === OWN_ONLY_ROLE) {
    if (module === 'wz_received') return 'full'
    if (module === 'cash_register') return permissions.includes('cash_reports') ? 'full' : 'none'
    return 'none'
  }
  if ((role === 'accountant' || role === 'accountant_admin') && isAccountantHiddenModule(module)) return 'none'
  const explicit = moduleLevelFor(levels, module)
  if (explicit) return explicit
  const def = PERSON_MODULES.find(m => m.key === module)
  if (!def) return 'full'
  if (module === 'si_msk') return ['company_owner', 'company_admin', 'accountant'].includes(role) ? 'full' : 'none'
  if (!canView(role, permissions, def.area)) return 'none'
  return permissions.includes(def.write) ? 'full' : 'view'
}

export function roleLabel(role: string): string {
  return isTeamRole(role) ? TEAM_ROLE_LABELS[role] : role
}

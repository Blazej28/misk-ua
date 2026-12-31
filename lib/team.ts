/**
 * Zespół firmy: role, szczegółowe uprawnienia, zaproszenia i prośby o dołączenie.
 * Plik bez zależności serwerowych, używany i w API, i w UI.
 */

import { MODULE_PARENT, type ModuleKey, moduleLabel } from '@/lib/modules'
import { isAccountantHiddenModule } from '@/lib/auth/accountant-hidden'

export const TEAM_ROLES = [
  'company_owner',
  'company_admin',
  'accountant',
  'hr',
  'invoicer',
  'viewer',
  'employee',
] as const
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
  { key: 'chief_accountant', label: 'Główna księgowa: otwiera zamknięte lata ksiąg i nadaje dostęp księgowym' },
  { key: 'fleet', label: 'Polisy, pojazdy i leasingi' },
  { key: 'bank', label: 'Rachunki bankowe i wyciągi' },
  { key: 'bank_balance', label: 'Stan konta: salda rachunków z połączonego banku' },
  { key: 'reports', label: 'Zestawienia: wydatki, opłacalność projektów, koszty ogólne' },
  { key: 'hr', label: 'Kadry i płace' },
  { key: 'payroll_view', label: 'Listy płac od kadr: tylko podgląd (do księgowania)' },
  { key: 'site_workers', label: 'Pracownicy na budowach: godziny, zdjęcia i dziennik budowy' },
  { key: 'cash_reports', label: 'Kasjer: dodawanie raportów z kasy fiskalnej' },
  { key: 'team', label: 'Zapraszanie osób i nadawanie uprawnień' },
] as const
export type Permission = (typeof PERMISSIONS)[number]['key']
export const PERMISSION_KEYS = PERMISSIONS.map(p => p.key) as Permission[]

export const DEFAULT_PERMISSIONS: Record<TeamRole, Permission[]> = {
  company_owner: [...PERMISSION_KEYS],
  // Zestawienia domyślnie widzi tylko Właściciel; innym można je zaznaczyć ręcznie
  // Salda rachunków (stan konta) domyślnie nie dla Administratora – Właściciel może je zaznaczyć w Dostępach firmy
  company_admin: PERMISSION_KEYS.filter(p => p !== 'reports' && p !== 'chief_accountant' && p !== 'bank_balance'),
  // Księgowa nie widzi Pracowników na budowach ani innych modułów właściciela (lib/auth/accountant-hidden.ts)
  accountant: ['invoices', 'documents', 'ksef', 'finance', 'fleet', 'bank', 'bank_balance', 'hr'],
  // Kadry: cały moduł Kadr (pracownicy, umowy, obecności, urlopy, delegacje, BHP, legalizacja, płace) i godziny
  // z budów (Pracownicy na budowach → listy obecności)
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
/** „Główna księgowa” to Księgowa z uprawnieniem chief_accountant (inne role go nie mają). */
export function isChiefMember(role: string | null | undefined, permissions: readonly string[]): boolean {
  return role === 'accountant' && permissions.includes('chief_accountant')
}

/** Uprawnienie głównej księgowej ma sens tylko przy roli Księgowa. */
export function permissionsForRole(role: string, permissions: Permission[]): Permission[] {
  return role === 'accountant' ? permissions : permissions.filter(p => p !== 'chief_accountant')
}

export function effectivePermissions(role: string, saved?: string[] | null): Permission[] {
  if (role === 'company_owner') return PERMISSION_KEYS.filter(p => p !== 'chief_accountant')
  if (role === OWN_ONLY_ROLE) {
    return Array.isArray(saved) ? cleanPermissions(saved).filter(p => EMPLOYEE_PERMISSIONS.includes(p)) : ['documents']
  }
  if (Array.isArray(saved)) return permissionsForRole(role, cleanPermissions(saved))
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
 * - 'timesheets': Listy godzin od brygadzistów – Kadry oraz brygadziści grup (sprawdzane na serwerze)
 * - 'team': Dostępy firmy (zespół, zaproszenia) – tylko Właściciel i Administrator
 * „Tylko podgląd” widzi całą księgowość, ale nie Kadry. Rola Kadry widzi tylko Kadry.
 * „Pracownik” widzi tylko 'documents', a w nich wyłącznie to, co sam dodał.
 */
export type ViewArea =
  | 'accounting'
  | 'invoices'
  | 'documents'
  | 'finance'
  | 'fleet'
  | 'bank'
  | 'reports'
  | 'hr'
  | 'team'
  | 'site_workers'
  | 'timesheets'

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
  if (area === 'team') return (isTeamAdminRole(role) && has('team')) || isChiefMember(role, permissions)
  if (area === 'site_workers')
    return role !== 'accountant' && role !== 'accountant_admin' && (isTeamAdminRole(role) || has('site_workers'))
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
  {
    key: 'site_protocols',
    label: 'Protokoły odbioru robót (zatwierdzanie, faktura z protokołu)',
    area: 'invoices',
    write: 'invoices',
    levels: MODULE_LEVELS,
  },
  { key: 'wz', label: moduleLabel('wz'), area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'recurring', label: 'Faktury cykliczne', area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'warehouse', label: moduleLabel('warehouse'), area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  {
    key: 'product_cards',
    label: moduleLabel('product_cards'),
    area: 'invoices',
    write: 'invoices',
    levels: MODULE_LEVELS,
  },
  {
    key: 'tire_storage',
    label: moduleLabel('tire_storage'),
    area: 'invoices',
    write: 'invoices',
    levels: MODULE_LEVELS,
  },
  { key: 'purchase_orders', label: 'Zamówienia zakupu', area: 'documents', write: 'documents', levels: MODULE_LEVELS },
  {
    key: 'nonconformities',
    label: 'Niezgodności i reklamacje',
    area: 'invoices',
    write: 'invoices',
    levels: MODULE_LEVELS,
  },
  { key: 'tire_storage', label: 'Przechowalnia opon', area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  {
    key: 'vehicle_history',
    label: 'Historia pojazdów (detailing, myjnia)',
    area: 'invoices',
    write: 'invoices',
    levels: MODULE_LEVELS,
  },
  {
    key: 'service_orders',
    label: 'Zlecenia serwisowe',
    area: 'invoices',
    write: 'invoices',
    levels: MODULE_LEVELS,
  },
  { key: 'complaints', label: 'Gwarancje i reklamacje', area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'job_time', label: 'Czas pracy na zleceniach', area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'fuel_cards', label: 'Karty paliwowe', area: 'fleet', write: 'fleet', levels: MODULE_LEVELS },
  {
    key: 'equipment_rental',
    label: 'Wypożyczalnia sprzętu',
    area: 'invoices',
    write: 'invoices',
    levels: MODULE_LEVELS,
  },
  {
    key: 'rentals',
    label: 'Najem lokali i rozliczanie mediów',
    area: 'invoices',
    write: 'invoices',
    levels: MODULE_LEVELS,
  },
  { key: 'recipes', label: 'Receptury i koszt dania', area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'passes', label: 'Karnety i pakiety usług', area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'bookings', label: 'Wizyty i rezerwacje', area: 'invoices', write: 'invoices', levels: MODULE_LEVELS },
  { key: 'insurance', label: 'Polisy', area: 'fleet', write: 'fleet', levels: MODULE_LEVELS },
  { key: 'vehicles', label: 'Pojazdy', area: 'fleet', write: 'fleet', levels: MODULE_LEVELS },
  { key: 'leases', label: 'Leasingi', area: 'fleet', write: 'fleet', levels: MODULE_LEVELS },
  { key: 'work_agency', label: 'Agencja pracy', area: 'hr', write: 'hr', levels: MODULE_LEVELS },
  { key: 'legalization', label: 'Legalizacja pobytu cudzoziemców', area: 'hr', write: 'hr', levels: MODULE_LEVELS },
  { key: 'wz_received', label: 'WZ od dostawców', area: 'documents', write: 'documents', levels: ['none'] },
  { key: 'cash_register', label: 'Kasa fiskalna', area: 'invoices', write: 'invoices', levels: ['none'] },
  { key: 'si_msk', label: 'MiSKa (asystentka w aplikacji)', area: 'accounting', write: 'invoices', levels: ['none'] },
]
export const PERSON_MODULE_KEYS = PERSON_MODULES.map(m => m.key)

const MODULE_TOKEN = /^module:([a-z_]+):(full|view|none)$/

/** Zapisane poziomy modułów osoby (tylko jawne wpisy). Właściciel – zawsze brak ograniczeń. */
export function moduleLevels(
  role: string | null | undefined,
  saved?: readonly string[] | null,
): Partial<Record<ModuleKey, ModuleLevel>> {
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
export function moduleLevelFor(
  levels: Partial<Record<ModuleKey, ModuleLevel>>,
  module: ModuleKey,
): ModuleLevel | undefined {
  if (levels[module]) return levels[module]
  const parent = MODULE_PARENT[module]
  return parent ? levels[parent] : undefined
}

/**
 * Moduły z danymi szczególnie wrażliwymi (kancelaria: PESEL, dokumenty tożsamości, PEP i sankcje klientów). „Wg roli”
 * mają je tylko Właściciel i Administrator; każdemu innemu dostęp nadaje się osobno w Dostępach firmy (audyt P6-01).
 */
export const GRANTED_ONLY_MODULES: readonly ModuleKey[] = []

/** Poziom modułu do sprawdzania dostępu: jak moduleLevelFor, ale moduł wrażliwy bez wpisu = „Brak dostępu”. */
export function accessLevelFor(
  role: string | null | undefined,
  levels: Partial<Record<ModuleKey, ModuleLevel>>,
  module: ModuleKey,
): ModuleLevel | undefined {
  return (
    moduleLevelFor(levels, module) ??
    (GRANTED_ONLY_MODULES.includes(module) && !isTeamAdminRole(role) ? 'none' : undefined)
  )
}

/**
 * Węższe role w agencji pracy (Agencja pracy → „Zespół”), zapisane w tej samej kolumnie co uprawnienia:
 * „agency:foreman:<projekt>” (jeden wpis na projekt) albo „agency:recruiter”. Taka osoba nie ma modułu ani żadnego
 * uprawnienia: wpuszczają ją tylko trasy, które wymieniają jej rolę (lib/auth/company-access.ts). Zgubienie wpisu
 * odbiera więc dostęp, a nie go poszerza.
 *
 * Firma może mieć kilka agencji (lib/work-agency/scope.ts). Rekruter i osoba od całej agencji widzą tylko wskazane
 * („agency:of:<projekt główny>”, pierwsza agencja: „agency:of:first”), a bez wpisu samą pierwszą. Brygadzista widzi
 * swoje projekty, więc tych wpisów nie ma.
 */
export const FIRST_AGENCY = 'first'
const AGENCY_OF = /^agency:of:(first|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/
export function agencyKeys(saved?: readonly string[] | null): string[] {
  const keys = (saved ?? []).flatMap(t => AGENCY_OF.exec(String(t))?.[1] ?? [])
  return keys.length ? [...new Set(keys)] : [FIRST_AGENCY]
}
/** Wpisy agencji do zapisania; sama pierwsza agencja nie potrzebuje wpisu. */
export const agencyOfTokens = (keys: readonly string[]) =>
  keys.length === 1 && keys[0] === FIRST_AGENCY ? [] : keys.map(k => `agency:of:${k}`)

export type AgencyRole = 'foreman' | 'recruiter'
export const AGENCY_ROLE_LABELS: Record<AgencyRole, string> = { foreman: 'Brygadzista', recruiter: 'Rekruter' }
const AGENCY_TOKEN = /^agency:(?:(recruiter)|(foreman):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))$/

export function agencyRole(
  role: string | null | undefined,
  saved?: readonly string[] | null,
): { role: AgencyRole; projects: string[] } | null {
  if (role !== 'invoicer' || !Array.isArray(saved)) return null
  const rest = saved.filter(t => !AGENCY_OF.test(String(t)))
  const found = rest.map(t => AGENCY_TOKEN.exec(String(t))).filter(m => m !== null)
  // Wpis agencji obok jakiegokolwiek innego dostępu nic nie znaczy
  if (!found.length || found.length !== rest.length) return null
  const projects = [...new Set(found.flatMap(m => (m[3] ? [m[3]] : [])))]
  if (found.some(m => m[1])) return projects.length ? null : { role: 'recruiter', projects: [] }
  return { role: 'foreman', projects }
}
export const agencyTokens = (role: AgencyRole, projects: readonly string[]) =>
  role === 'foreman' ? projects.map(p => `agency:foreman:${p}`) : ['agency:recruiter']

/** Nazwa dostępu osoby (w zaproszeniu, w Dostępach firmy): rola w agencji albo zwykła rola. */
export function accessLabel(role: string, saved?: readonly string[] | null): string {
  const a = agencyRole(role, saved)
  if (a) return `${AGENCY_ROLE_LABELS[a.role]} (Agencja pracy)`
  return isAgencyOnly(role, saved) ? 'Agencja pracy' : roleLabel(role)
}

/**
 * Osoba, która pracuje tylko w agencji (np. rekruterka w agencji prowadzonej przez większą firmę): jedyny jej dostęp to
 * moduł „Agencja pracy”. Serwer odmawia jej wszędzie indziej (lib/auth/company-access.ts), a program pokazuje jej
 * samą agencję pod jej nazwą i logo.
 */
export function isAgencyOnly(role: string | null | undefined, saved?: readonly string[] | null): boolean {
  if (agencyRole(role, saved)) return true
  if (role !== 'invoicer' && role !== 'hr') return false
  if (effectivePermissions(role, saved ? [...saved] : null).length) return false
  const granted = Object.entries(moduleLevels(role, saved)).filter(([, l]) => l !== 'none')
  return granted.length === 1 && granted[0][0] === 'work_agency'
}

/** Wpisy modułów do zapisania (z żądania albo z mapy), tylko znane moduły i dozwolone poziomy. */
export function cleanModuleTokens(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return Object.entries(
    moduleLevels(
      'x',
      v.filter((t): t is string => typeof t === 'string'),
    ),
  ).map(([k, l]) => `module:${k}:${l}`)
}

export function moduleTokens(levels: Partial<Record<ModuleKey, ModuleLevel>>): string[] {
  return cleanModuleTokens(
    Object.entries(levels)
      .filter(([, l]) => !!l)
      .map(([k, l]) => `module:${k}:${l}`),
  )
}

/** Uprawnienia + poziomy modułów w jednej liście do zapisu w company_users.permissions. */
export function accessToSave(role: string, v: unknown): string[] {
  const perms = permissionsForRole(role, cleanPermissions(v))
  // Pracownik ma dostęp tylko do własnych dokumentów – poziomy modułów go nie dotyczą
  if (role === OWN_ONLY_ROLE) return perms
  const saved = Array.isArray(v) ? v.map(String) : null
  const agency = agencyRole(role, saved)
  const of = isAgencyOnly(role, saved) && agency?.role !== 'foreman' ? agencyOfTokens(agencyKeys(saved)) : []
  if (agency) return [...agencyTokens(agency.role, agency.projects), ...of]
  return [...perms, ...cleanModuleTokens(v), ...of]
}

/**
 * Faktyczny dostęp osoby do modułu (do zestawienia „Kto ma jaki dostęp” i „Moje dostępy”).
 * Nie uwzględnia wyłączenia modułu w całej firmie – to pokazujemy osobno.
 */
export function effectiveModuleLevel(
  role: string,
  permissions: readonly string[],
  levels: Partial<Record<ModuleKey, ModuleLevel>>,
  module: ModuleKey,
): ModuleLevel {
  if (role === 'company_owner') return 'full'
  if (role === OWN_ONLY_ROLE) {
    if (module === 'wz_received') return 'full'
    if (module === 'cash_register') return permissions.includes('cash_reports') ? 'full' : 'none'
    return 'none'
  }
  if ((role === 'accountant' || role === 'accountant_admin') && isAccountantHiddenModule(module)) return 'none'
  const explicit = accessLevelFor(role, levels, module)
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

/** Nazwa roli osoby w zespole: Księgowa z uprawnieniem chief_accountant to „Główna księgowa”. */
export function memberRoleLabel(role: string, permissions: readonly string[]): string {
  return isChiefMember(role, permissions) ? 'Główna księgowa' : roleLabel(role)
}

/**
 * Zespół firmy: role, szczegółowe uprawnienia, zaproszenia i prośby o dołączenie.
 * Plik bez zależności serwerowych, używany i w API, i w UI.
 */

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
  hr: 'Dostęp do Kadr: pracownicy, umowy, nieobecności, płace',
  invoicer: 'Wystawia faktury',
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
  hr: ['hr'],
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
export type ViewArea = 'accounting' | 'invoices' | 'documents' | 'finance' | 'fleet' | 'bank' | 'reports' | 'hr' | 'team' | 'site_workers'

/** Zespołem firmy (Dostępy firmy) zarządzają tylko Właściciel i Administrator. */
export function isTeamAdminRole(role: string | null | undefined): boolean {
  return role === 'company_owner' || role === 'company_admin'
}

export function canView(role: string | null | undefined, permissions: readonly string[], area: ViewArea): boolean {
  const has = (p: Permission) => permissions.includes(p)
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

export function roleLabel(role: string): string {
  return isTeamRole(role) ? TEAM_ROLE_LABELS[role] : role
}

import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSession, getSessionUser, type SessionUser } from '@/lib/session'
import { canView, effectivePermissions, isOwnOnlyRole, moduleLevelFor, moduleLevels, type ModuleLevel, type Permission, type ViewArea } from '@/lib/team'
import { moduleLabel, type ModuleKey } from '@/lib/modules'
import { moduleDisabledMessage } from '@/lib/modules/server'
import { isWriteRequest } from '@/lib/auth/write-request'
import { ACCOUNTANT_HIDDEN_MESSAGE, accountantBlockedModule } from '@/lib/auth/accountant-hidden'

/**
 * Wspólne sprawdzenie dostępu do firmy dla tras API.
 *
 * - użytkownik pochodzi z bazy (usunięte konto = brak dostępu, rola zawsze aktualna),
 * - dostęp ma tylko osoba z wierszem w company_users tej firmy (firma nieusunięta)
 *   albo superadmin; inne role „globalne” NIE dają dostępu do cudzych firm,
 * - opcjonalnie wymagane uprawnienie (np. 'invoices', 'ksef'), liczone tak samo jak w panelu Zespół,
 * - opcjonalnie moduł dodatkowy (np. 'projects'): gdy firma go wyłączyła, 403 także dla superadmina,
 * - rola „Pracownik” (employee) dostaje 403 wszędzie, chyba że trasa poda ownOnly: true – wtedy sama
 *   musi zawęzić dane do rekordów dodanych przez tę osobę (access.ownOnly).
 */

export interface CompanyAccess {
  user: SessionUser
  isSuperAdmin: boolean
  role: string | null
  permissions: Permission[]
  /** Rola „Pracownik”: trasa pokazuje i zmienia tylko rekordy dodane przez tę osobę. */
  ownOnly: boolean
  /** Poziomy modułów ustawione tej osobie w Dostępach firmy (brak wpisu = wg roli). */
  moduleLevels?: Partial<Record<ModuleKey, ModuleLevel>>
  /** Superadmin oglądający program „jako” tę osobę (user to wtedy oglądana osoba). */
  previewBy?: { id: string; name: string; email: string }
}

const ROLE_ORDER = ['company_owner', 'company_admin', 'accountant', 'hr', 'invoicer', 'viewer', 'employee']

type Result<T> = ({ error?: undefined } & T) | { error: NextResponse }

export function jsonError(status: number, error: string) {
  return NextResponse.json({ success: false, error }, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function requireUser(): Promise<Result<{ user: SessionUser }>> {
  const user = await getSessionUser()
  if (!user) return { error: jsonError(401, 'Zaloguj się ponownie') }
  return { user }
}

/** Osoba z rolą „Tylko podgląd” próbuje coś zmienić. */
export const VIEW_ONLY_MESSAGE = 'Ви маєте лише перегляд. Зміни може внести особа з повним доступом.'

/** Najmocniejsza rola z kilku wierszy company_users tej samej osoby. */
export function strongestMembership<T extends { role: string }>(rows: T[]): T | null {
  return [...rows].sort((a, b) => rank(a.role) - rank(b.role))[0] ?? null
}
function rank(role: string) {
  const i = ROLE_ORDER.indexOf(role)
  return i === -1 ? ROLE_ORDER.length : i
}

export async function requireCompanyAccess(
  companyId: string | null | undefined,
  opts: { permission?: Permission; view?: ViewArea; module?: ModuleKey; ownOnly?: boolean; write?: boolean } = {},
): Promise<Result<{ access: CompanyAccess }>> {
  // Wydajność: wiersz w company_users dla osoby z ciasteczka pobieramy równolegle z kontem (wcześniej po kolei:
  // 2 rundy do bazy na każde żądanie API). Używamy go tylko, gdy konto z bazy to ta sama osoba.
  let session: Awaited<ReturnType<typeof getSession>> = null
  try {
    session = companyId ? await getSession() : null
  } catch {
    session = null // bez ciasteczek (np. wywołanie poza żądaniem) – po prostu bez przyspieszenia
  }
  const prefetched = session && companyId ? memberRows(session.uid, companyId) : null
  prefetched?.catch(() => undefined) // nieużyty (np. superadmin) nie może dać „unhandled rejection”
  const u = await requireUser()
  if (u.error) return u
  const user = u.user
  if (!companyId) return { error: jsonError(400, 'Brak firmy') }
  const rowsFor = (id: string) => (prefetched && session?.uid === id ? prefetched : memberRows(id, companyId))

  const isSuperAdmin = user.role === 'super_admin'
  // „Widok jako użytkownik”: getSessionUser zwrócił już wybraną osobę, więc liczymy dostęp dokładnie jak u niej
  if (user.previewBy) {
    const g = await memberAccess(user, companyId, opts, rowsFor(user.id))
    if (g.error) return g
    return { access: { ...g.access, previewBy: user.previewBy } }
  }
  if (isSuperAdmin) {
    if (opts.module) {
      const off = await moduleDisabledMessage(companyId, opts.module)
      if (off) return { error: jsonError(403, off) }
    }
    return { access: { user, isSuperAdmin, role: null, permissions: effectivePermissions('company_owner'), ownOnly: false } }
  }

  return memberAccess(user, companyId, opts, rowsFor(user.id))
}

type MemberRow = { role: string; permissions: string[] | null }

/** Wiersze tej osoby w company_users firmy (firma nieusunięta). */
async function memberRows(userId: string, companyId: string): Promise<MemberRow[]> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('role, permissions, companies!inner(deleted_at)')
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .is('companies.deleted_at', null)
  return (data ?? []) as MemberRow[]
}

/** Dostęp członka firmy liczony z jego wiersza w company_users (bez wyjątków dla superadmina). */
async function memberAccess(
  user: SessionUser,
  companyId: string,
  opts: { permission?: Permission; view?: ViewArea; module?: ModuleKey; ownOnly?: boolean; write?: boolean },
  rowsPromise: Promise<MemberRow[]>,
): Promise<Result<{ access: CompanyAccess }>> {
  const rows = await rowsPromise
  const m = strongestMembership(rows)
  if (!m) return { error: jsonError(403, 'Nie masz dostępu do tej firmy') }

  const ownOnly = isOwnOnlyRole(m.role)
  // Pracownik tylko tam, gdzie trasa umie pokazać mu wyłącznie jego własne rekordy
  if (ownOnly && !opts.ownOnly) return { error: jsonError(403, 'Pracownik ma dostęp tylko do swoich dokumentów') }
  const permissions = effectivePermissions(m.role, m.permissions)
  // Dostęp do modułu ustawiony tej osobie w Dostępach firmy (Brak / Tylko podgląd / Pełny); Pracownik – bez zmian
  const levels = ownOnly ? {} : moduleLevels(m.role, m.permissions)
  const level = opts.module ? moduleLevelFor(levels, opts.module) : undefined
  if (level === 'none') return { error: jsonError(403, personModuleMessage(opts.module!, 'none')) }
  if (level === 'view' && opts.permission) return { error: jsonError(403, personModuleMessage(opts.module!, 'view')) }
  // Rola „Tylko podgląd” i moduł „Tylko podgląd” niczego nie zmieniają (sam `view` przepuszcza podgląd)
  if ((m.role === 'viewer' || level === 'view') && (opts.write ?? (await isWriteRequest()))) {
    return { error: jsonError(403, level === 'view' ? personModuleMessage(opts.module!, 'view') : VIEW_ONLY_MESSAGE) }
  }
  // Pełny dostęp (albo podgląd) nadany osobno zastępuje obszar i uprawnienie roli – tylko w trasach tego modułu
  if (!level) {
    if (opts.permission && !permissions.includes(opts.permission)) {
      return { error: jsonError(403, 'Nie masz uprawnień do tej operacji') }
    }
    if (opts.view && !canView(m.role, permissions, opts.view)) {
      return { error: jsonError(403, 'Nie masz dostępu do tej części aplikacji') }
    }
  }
  // Moduły użytkowe właściciela (Oferty, Pracownicy na budowach, protokolanci, opony): Księgowa nie ma dostępu
  if (accountantBlockedModule(m.role, opts.module)) return { error: jsonError(403, ACCOUNTANT_HIDDEN_MESSAGE) }
  if (opts.module) {
    const off = await moduleDisabledMessage(companyId, opts.module)
    if (off) return { error: jsonError(403, off) }
  }
  return { access: { user, isSuperAdmin: false, role: m.role, permissions, ownOnly, moduleLevels: levels } }
}

/** Komunikat, gdy osoba nie ma dostępu do modułu albo ma tylko podgląd (Dostępy firmy → Moduły). */
export function personModuleMessage(module: ModuleKey, level: 'none' | 'view'): string {
  return level === 'none'
    ? `Ви не маєте доступу до модуля «${moduleLabel(module)}». Доступ надає власник у «Доступах фірми».`
    : `Модуль «${moduleLabel(module)}» доступний вам лише для перегляду. Зміни може внести особа з повним доступом.`
}

/**
 * Firmy (nieusunięte), do których użytkownik ma dostęp. null = wszystkie (tylko superadmin).
 * Bez firm, w których osoba jest tylko „Pracownikiem” (widzi tam wyłącznie własne dokumenty).
 */
export async function companyIdsForUser(user: SessionUser, opts: { write?: boolean } = {}): Promise<string[] | null> {
  if (user.role === 'super_admin') return null
  // Zapis: bez firm, w których osoba ma tylko podgląd
  const write = opts.write ?? (await isWriteRequest())
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('company_id, role, companies!inner(deleted_at)')
    .eq('user_id', user.id)
    .is('companies.deleted_at', null)
  return [...new Set((data ?? []).filter((r: { role: string }) => !isOwnOnlyRole(r.role) && !(write && r.role === 'viewer')).map((r: { company_id: string }) => r.company_id))]
}

/** Operacja na własnym koncie (userId z żądania musi być zalogowaną osobą) albo superadmin. */
export async function requireSelf(userId: string | null | undefined): Promise<Result<{ user: SessionUser }>> {
  const u = await requireUser()
  if (u.error) return u
  if (u.user.role === 'super_admin') return u
  if (!userId || userId !== u.user.id) return { error: jsonError(403, 'Brak dostępu do danych innego użytkownika') }
  return u
}

const STAFF_ROLES = new Set(['super_admin', 'accountant', 'accountant_admin'])
const COMPANY_ACCOUNTANT_ROLES = ['accountant', 'accountant_admin']

/** Firmy (nieusunięte), w których osoba ma rolę księgowej w company_users. */
export async function accountantCompanyIds(userId: string): Promise<string[]> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('company_id, companies!inner(deleted_at)')
    .eq('user_id', userId)
    .in('role', COMPANY_ACCOUNTANT_ROLES)
    .is('companies.deleted_at', null)
  return [...new Set((data ?? []).map((r: { company_id: string }) => r.company_id))].sort()
}

/**
 * Czy osoba ma w którejś (nieusuniętej) firmie rolę inną niż księgowa (właściciel, administrator, pracownik…).
 * false = jest wyłącznie księgową swoich klientów: po zalogowaniu zawsze Panel księgowej (lib/auth/landing.ts).
 */
export async function hasClientCompanies(userId: string): Promise<boolean> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('role, companies!inner(deleted_at)')
    .eq('user_id', userId)
    .is('companies.deleted_at', null)
  return ((data ?? []) as { role: string }[]).some(r => !COMPANY_ACCOUNTANT_ROLES.includes(r.role))
}

/**
 * Panel księgowej (pulpit, kalendarz terminów): konto księgowe/superadmin widzi swoje firmy jak dotąd,
 * a osoba z kontem „client”, która jest księgową w którejś firmie, widzi tylko te firmy.
 * scope = null oznacza wszystkie firmy (superadmin).
 */
export async function requireAccountantPanel(): Promise<Result<{ user: SessionUser; scope: string[] | null }>> {
  const u = await requireUser()
  if (u.error) return u
  if (STAFF_ROLES.has(u.user.role)) return { user: u.user, scope: await companyIdsForUser(u.user) }
  const ids = await accountantCompanyIds(u.user.id)
  if (!ids.length) return { error: jsonError(403, 'Tylko dla księgowych') }
  return { user: u.user, scope: ids }
}

/** Konto księgowe (księgowa / biuro) albo superadmin – np. narzędzia AI i wzorce odpowiedzi. */
export async function requireStaff(): Promise<Result<{ user: SessionUser }>> {
  const u = await requireUser()
  if (u.error) return u
  if (!STAFF_ROLES.has(u.user.role)) return { error: jsonError(403, 'Tylko dla księgowych') }
  return u
}

/** Tylko superadmin (sprawdzany w bazie). */
export async function requireSuperAdminUser(): Promise<Result<{ user: SessionUser }>> {
  const u = await requireUser()
  if (u.error) return u
  // W „Widoku jako” u.user to oglądana osoba: narzędzia superadmina są wtedy niedostępne, jak u niej
  if (u.user.role !== 'super_admin') return { error: jsonError(403, 'Tylko superadmin ma dostęp') }
  return u
}

/**
 * Sprawdza dostęp do firmy, do której należy wiersz tabeli (np. wiadomość, powiadomienie).
 * Zwraca 404, gdy wiersza nie ma, żeby nie zdradzać istnienia cudzych rekordów.
 */
export async function requireRowCompanyAccess(
  table: string,
  id: string | null | undefined,
  opts: { permission?: Permission; view?: ViewArea; module?: ModuleKey; ownOnly?: boolean; write?: boolean; idColumn?: string; companyColumn?: string } = {},
): Promise<Result<{ access: CompanyAccess; companyId: string | null }>> {
  const u = await requireUser()
  if (u.error) return u
  if (!id) return { error: jsonError(400, 'Brak identyfikatora') }
  const supabase = createServiceRoleClient()
  const col = opts.companyColumn ?? 'company_id'
  const { data } = await supabase
    .from(table)
    .select(col)
    .eq(opts.idColumn ?? 'id', id)
    .maybeSingle()
  if (!data) return { error: jsonError(404, 'Nie znaleziono') }
  const companyId = (data as unknown as Record<string, string | null>)[col] ?? null
  if (!companyId) {
    if (u.user.role === 'super_admin') {
      return { access: { user: u.user, isSuperAdmin: true, role: null, permissions: effectivePermissions('company_owner'), ownOnly: false }, companyId }
    }
    return { error: jsonError(403, 'Brak dostępu') }
  }
  const g = await requireCompanyAccess(companyId, { permission: opts.permission, view: opts.view, module: opts.module, ownOnly: opts.ownOnly, write: opts.write })
  if (g.error) return g
  return { access: g.access, companyId }
}

/** Zostawia z listy tylko firmy, do których użytkownik ma dostęp. */
export async function filterAccessibleCompanyIds(user: SessionUser, ids: string[]): Promise<string[]> {
  const allowed = await companyIdsForUser(user)
  if (allowed === null) return ids
  const set = new Set(allowed)
  return ids.filter(id => set.has(id))
}

/**
 * Firmy, w których użytkownik może oglądać dany obszar (np. 'documents'). null = wszystkie (superadmin).
 * Pracownik (rola z dostępem tylko do własnych rekordów) nie dostaje tu żadnej firmy.
 */
export async function companyIdsWithView(
  user: SessionUser,
  view: ViewArea,
  opts: { membersOnly?: boolean } = {},
): Promise<string[] | null> {
  // membersOnly: także superadmin dostaje tylko firmy, w których ma wiersz w company_users
  // (widoki „moje firmy” nie mogą mieszać dokumentów cudzych firm)
  if (user.role === 'super_admin' && !opts.membersOnly) return null
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('company_id, role, permissions, companies!inner(deleted_at)')
    .eq('user_id', user.id)
    .is('companies.deleted_at', null)
  const ok = new Set<string>()
  for (const r of (data ?? []) as { company_id: string; role: string; permissions: string[] | null }[]) {
    if (isOwnOnlyRole(r.role)) continue
    if (canView(r.role, effectivePermissions(r.role, r.permissions), view)) ok.add(r.company_id)
  }
  return [...ok]
}

/** Czy rekord (dokument / faktura) może zobaczyć lub zmienić osoba z dostępem tylko do własnych rekordów. */
export function ownsRecord(access: CompanyAccess, addedBy: string | null | undefined): boolean {
  return !access.ownOnly || (!!addedBy && addedBy === access.user.id)
}

/**
 * Komunikat, gdy osoba ma w tej firmie wyłączony moduł (albo tylko podgląd, gdy write) – dla ścieżek poza trasami API,
 * np. poleceń na WhatsAppie. null = może działać (także przy błędzie zapytania).
 */
export async function personModuleBlocked(companyId: string, userId: string, module: ModuleKey, write = true): Promise<string | null> {
  try {
    const { data } = await createServiceRoleClient()
      .from('company_users')
      .select('role, permissions')
      .eq('company_id', companyId)
      .eq('user_id', userId)
    const m = strongestMembership((data ?? []) as { role: string; permissions: string[] | null }[])
    if (!m) return null
    const level = moduleLevelFor(moduleLevels(m.role, m.permissions), module)
    if (level === 'none') return personModuleMessage(module, 'none')
    if (level === 'view' && write) return personModuleMessage(module, 'view')
    return null
  } catch {
    return null
  }
}

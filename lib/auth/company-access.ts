import { isWriteRequest } from '@/lib/auth/write-request'
import { apiError } from '@/lib/http/api-errors'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { NextResponse } from 'next/server'
import { safeErrorText } from '@/lib/security/safe-error'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { hiddenHrDocumentIds } from '@/lib/documents/hr-only'
import { getSession, getSessionUser, type SessionUser } from '@/lib/session'
import {
  canView,
  effectivePermissions,
  agencyKeys,
  agencyRole,
  isAgencyOnly,
  type AgencyRole,
  isOwnOnlyRole,
  accessLevelFor,
  moduleLevels,
  type ModuleLevel,
  type Permission,
  type ViewArea,
} from '@/lib/team'
import { moduleLabel, type ModuleKey } from '@/lib/modules'
import { moduleDisabledMessage } from '@/lib/modules/server'
import {
  ACCOUNTANT_HIDDEN_MESSAGE,
  accountantBlockedModule,
  isCompanyAccountantRole,
} from '@/lib/auth/accountant-hidden'
import {
  noteSuperAdminCompanyAccess,
  superAdminEntryConfirmed,
  SUPERADMIN_CONFIRM_TEXT,
} from '@/lib/auth/superadmin-audit'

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
  /** Dostęp tylko do modułu „Agencja pracy”: poza nim osoba widzi najwyżej własne rekordy (ownOnly = true). */
  agencyOnly?: boolean
  /** Węższa rola w agencji (brygadzista swoich projektów, rekruter); trasa sama zawęża dane. */
  agency?: { role: AgencyRole; projects: string[] }
  /** Osoba tylko od agencji: które agencje firmy widzi (lib/work-agency/scope.ts); undefined = wszystkie */
  agencies?: string[]
  /** Uprawnienia z roli Księgowa tej osoby, gdy ma ją obok mocniejszej (np. Właściciel i Księgowa naraz). */
  accountantPermissions?: Permission[]
  /** Poziomy modułów ustawione tej osobie w Dostępach firmy (brak wpisu = wg roli). */
  moduleLevels?: Partial<Record<ModuleKey, ModuleLevel>>
  /** Wszystkie role tej osoby w firmie (np. Właściciel i Księgowa naraz); `role` to najsilniejsza z nich. */
  roles?: string[]
  /** Superadmin oglądający program „jako” tę osobę (user to wtedy oglądana osoba). */
  previewBy?: { id: string; name: string; email: string }
}

interface AccessOptions {
  permission?: Permission
  view?: ViewArea
  module?: ModuleKey
  ownOnly?: boolean
  write?: boolean
  /** Węższe role agencji, które trasa obsługuje (domyślnie żadna) */
  agencyRoles?: AgencyRole[]
}

const ROLE_ORDER = ['company_owner', 'company_admin', 'accountant', 'hr', 'invoicer', 'viewer', 'employee']

type Result<T> = ({ error?: undefined } & T) | { error: NextResponse }

export function jsonError(status: number, error: string) {
  // Komunikat bazy (nazwy tabel, kolumn) zamieniamy na zwykłe zdanie; teksty programu przechodzą bez zmian
  return NextResponse.json(
    { success: false, error: safeErrorText(error, { denied: status === 401 || status === 403 }) },
    { status, headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function requireUser(): Promise<Result<{ user: SessionUser }>> {
  const user = await getSessionUser()
  if (!user) return { error: apiError(401, 'login') }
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
  opts: AccessOptions = {},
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
  if (!companyId) return { error: apiError(400, 'company_missing') }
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
    // Wejście w cudzą firmę zawsze zostawia ślad w „Dostępach firmy”, także bez okna z powodem
    await noteSuperAdminCompanyAccess(user, companyId, rowsFor(user.id))
    // Zmiany w cudzej firmie dopiero po potwierdzeniu wejścia z powodem (odczyt jest zapisany w dzienniku wyżej)
    if (opts.write && !(await superAdminEntryConfirmed(user.id, companyId, rowsFor(user.id))))
      return { error: jsonError(403, SUPERADMIN_CONFIRM_TEXT) }
    return {
      access: { user, isSuperAdmin, role: null, permissions: effectivePermissions('company_owner'), ownOnly: false },
    }
  }

  return memberAccess(user, companyId, opts, rowsFor(user.id))
}

/**
 * Tak/nie: czy ta osoba ma dostęp do firmy – te same zasady co requireCompanyAccess (najmocniejsza rola, Pracownik,
 * poziomy modułów, Tylko podgląd przy `write`, moduły ukryte przed Księgową, moduł wyłączony w firmie).
 * Dla tras, które już mają użytkownika i sprawdzają dostęp w środku logiki (przegląd architektury E-02;
 * zastępuje dawne hasCompanyAccess z lib/session.ts, które przepuszczało dowolny pasujący wiersz).
 */
export async function canAccessCompany(
  user: { id: string; role?: string | null },
  companyId: string | null | undefined,
  opts: { permission?: Permission; view?: ViewArea; module?: ModuleKey; write?: boolean } = {},
): Promise<boolean> {
  if (!companyId) return false
  if (user.role === 'super_admin') {
    if (opts.module && (await moduleDisabledMessage(companyId, opts.module))) return false
    const rows = memberRows(user.id, companyId)
    await noteSuperAdminCompanyAccess(user as { id: string }, companyId, rows)
    if (opts.write) return superAdminEntryConfirmed(user.id, companyId, rows)
    return true
  }
  const g = await memberAccess(user as SessionUser, companyId, opts, memberRows(user.id, companyId))
  return !g.error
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
  opts: AccessOptions,
  rowsPromise: Promise<MemberRow[]>,
): Promise<Result<{ access: CompanyAccess }>> {
  const rows = await rowsPromise
  const m = strongestMembership(rows)
  if (!m) return { error: jsonError(403, 'Nie masz dostępu do tej firmy') }

  const ownOnly = isOwnOnlyRole(m.role)
  // Pracownik tylko tam, gdzie trasa umie pokazać mu wyłącznie jego własne rekordy
  if (ownOnly && !opts.ownOnly) return { error: jsonError(403, 'Pracownik ma dostęp tylko do swoich dokumentów') }
  // Osoba tylko od agencji pracy: moduł agencji albo trasy bezpieczne dla Pracownika, nic więcej z firmy
  const agencyOnly = isAgencyOnly(m.role, m.permissions)
  if (agencyOnly && opts.module !== 'work_agency' && (!opts.ownOnly || opts.module))
    return { error: jsonError(403, 'Masz dostęp tylko do Agencji pracy. Szerszy dostęp nadaje właściciel firmy.') }
  // Brygadzista i rekruter: z modułu tylko trasy, które wymieniają ich rolę
  const agency = agencyRole(m.role, m.permissions) ?? undefined
  if (agency && opts.module && !opts.agencyRoles?.includes(agency.role))
    return { error: jsonError(403, 'Twoja rola w agencji nie obejmuje tej części. Szerszy dostęp nadaje właściciel.') }
  const permissions = effectivePermissions(m.role, m.permissions)
  // Dostęp do modułu ustawiony tej osobie w Dostępach firmy (Brak / Tylko podgląd / Pełny); Pracownik – bez zmian
  const levels = ownOnly ? {} : moduleLevels(m.role, m.permissions)
  const level = agency && opts.module ? 'full' : opts.module ? accessLevelFor(m.role, levels, opts.module) : undefined
  if (level === 'none') return { error: jsonError(403, personModuleMessage(opts.module!, 'none')) }
  // write: trasa zmienia dane – rola „Podgląd” i moduł „Tylko podgląd” nie mogą (sam `view` przepuszcza podgląd)
  if (opts.write && (m.role === 'viewer' || level === 'view')) {
    return { error: jsonError(403, 'Masz tylko podgląd. Zmiany może zrobić osoba z pełnym dostępem.') }
  }
  // Biuro zawieszone przez MiSK (np. brak opłaty): podgląd zostaje, zmian nie ma – u siebie i u klientów
  if (opts.write && (await suspendedOfficeBlocks(user.id, companyId, rows).catch(() => false))) {
    return { error: jsonError(403, OFFICE_SUSPENDED_TEXT) }
  }
  if (level === 'view' && opts.permission) return { error: jsonError(403, personModuleMessage(opts.module!, 'view')) }
  // Rola „Tylko podgląd” i moduł „Tylko podgląd” niczego nie zmieniają (sam `view` przepuszcza podgląd)
  if ((m.role === 'viewer' || level === 'view') && (opts.write ?? (await isWriteRequest()))) {
    return { error: jsonError(403, level === 'view' ? personModuleMessage(opts.module!, 'view') : VIEW_ONLY_MESSAGE) }
  }
  // Pełny dostęp (albo podgląd) nadany osobno zastępuje obszar i uprawnienie roli – tylko w trasach tego modułu
  if (!level) {
    if (opts.permission && !permissions.includes(opts.permission)) {
      return { error: apiError(403, 'no_permission') }
    }
    if (opts.view && !canView(m.role, permissions, opts.view)) {
      return { error: jsonError(403, 'Nie masz dostępu do tej części aplikacji') }
    }
  }
  // Moduły użytkowe właściciela (Oferty, Pracownicy na budowach, protokolanci, opony): Księgowa nie ma dostępu
  if (accountantBlockedModule(m.role, opts.module)) return { error: jsonError(403, ACCOUNTANT_HIDDEN_MESSAGE) }
  // Moduł wyłączony przez właściciela nie odcina Księgowej: ona sama decyduje, co jej potrzebne do pracy (decyzja 17.12.2026)
  if (opts.module && !isCompanyAccountantRole(m.role)) {
    const off = await moduleDisabledMessage(companyId, opts.module)
    if (off) return { error: jsonError(403, off) }
  }
  return {
    access: {
      user,
      isSuperAdmin: false,
      role: m.role,
      permissions,
      ownOnly: ownOnly || agencyOnly,
      agencyOnly,
      agency,
      agencies: agencyOnly ? agencyKeys(m.permissions) : undefined,
      moduleLevels: levels,
      accountantPermissions: accountantRowPermissions(rows),
      roles: [...new Set((rows ?? []).map(r => String(r.role)))],
    },
  }
}

export const OFFICE_SUSPENDED_TEXT =
  'Biuro jest zawieszone przez MiSK (np. brak opłaty). Możesz przeglądać dane, ale zmiany są zablokowane. Napisz na kontakt@mojasuperksiegowa.pl.'

let suspendedCache: { at: number; ids: Set<string> } | null = null

/** Biura zawieszone przez MiSK (office_commission_offices.suspended_at, migracja 417); pamięć na 30 s. */
async function suspendedOffices(): Promise<Set<string>> {
  if (suspendedCache && Date.now() - suspendedCache.at < 30_000) return suspendedCache.ids
  const { data, error } = await createServiceRoleClient()
    .from('office_commission_offices')
    .select('company_id')
    .not('suspended_at', 'is', null)
  // Brak kolumny (baza przed migracją 417) = nikt nie jest zawieszony
  const ids = new Set(error ? [] : (data ?? []).map(r => String(r.company_id)))
  suspendedCache = { at: Date.now(), ids }
  return ids
}

/**
 * Zmiana danych zablokowana: firma sama jest zawieszonym biurem albo osoba prowadzi ją jako Księgowa,
 * będąc Właścicielem/Administratorem zawieszonego biura.
 */
async function suspendedOfficeBlocks(userId: string, companyId: string, rows: MemberRow[]): Promise<boolean> {
  const ids = await suspendedOffices()
  if (!ids.size) return false
  if (ids.has(companyId)) return true
  if (!rows.some(r => r.role === 'accountant')) return false
  return runsOneOf(userId, ids)
}

/** Czy osoba jest Właścicielem/Administratorem któregoś z podanych biur. */
async function runsOneOf(userId: string, ids: Set<string>): Promise<boolean> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('company_id')
    .eq('user_id', userId)
    .in('company_id', [...ids])
    .in('role', ['company_owner', 'company_admin'])
    .limit(1)
  return (data ?? []).length > 0
}

/**
 * Firmy z listy, w których ta osoba nie może teraz nic zmienić, bo biuro jest zawieszone (te same zasady co `write`
 * w requireCompanyAccess, dla ścieżek bez sesji: WhatsApp – audyt SEC-24). Superadmina, jak w aplikacji, to nie dotyczy.
 * Błąd odczytu nie blokuje, tak samo jak w aplikacji.
 */
export async function suspendedCompanyIds(userId: string, companyIds: string[]): Promise<string[]> {
  try {
    if (!companyIds.length || !(await suspendedOffices()).size) return []
    const db = createServiceRoleClient()
    const [{ data: me }, { data }] = await Promise.all([
      db.from('users').select('role').eq('id', userId).maybeSingle(),
      db
        .from('company_users')
        .select('company_id, role, permissions')
        .eq('user_id', userId)
        .in('company_id', companyIds),
    ])
    if (me?.role === 'super_admin') return []
    const rows = (data ?? []) as (MemberRow & { company_id: string })[]
    const out: string[] = []
    for (const id of new Set(companyIds)) {
      const own = rows.filter(r => r.company_id === id)
      if (await suspendedOfficeBlocks(userId, id, own)) out.push(id)
    }
    return out
  } catch (e) {
    console.error('[company-access] zawieszone biura:', (e as Error).message)
    return []
  }
}

/**
 * Blokada zapisu w trasach Panelu biura, które nie dotyczą jednej firmy klienta (nowy klient, Mój dzień, AML, czas
 * pracy): `officeId` jest zawieszonym biurem albo osoba jest Właścicielem/Administratorem zawieszonego biura.
 * null = wolno. Superadmina nie dotyczy, a błąd odczytu nie blokuje – jak w requireCompanyAccess.
 */
export async function officeWriteBlocked(
  user: Pick<SessionUser, 'id' | 'role'>,
  officeId?: string | null,
): Promise<NextResponse | null> {
  if (user.role === 'super_admin') return null
  try {
    const ids = await suspendedOffices()
    if (!ids.size) return null
    if (!(officeId && ids.has(officeId)) && !(await runsOneOf(user.id, ids))) return null
    return jsonError(403, OFFICE_SUSPENDED_TEXT)
  } catch (e) {
    console.error('[company-access] zawieszone biura:', (e as Error).message)
    return null
  }
}

function accountantRowPermissions(rows: unknown[] | null): Permission[] | undefined {
  const r = ((rows ?? []) as { role: string; permissions: string[] | null }[]).find(x => x.role === 'accountant')
  return r ? effectivePermissions('accountant', r.permissions) : undefined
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
 * withoutViewer: także bez firm z samą rolą „Tylko podgląd” (panel biura, wysyłka wiadomości – H-06).
 */
export async function companyIdsForUser(
  user: SessionUser,
  opts: { withoutViewer?: boolean; officeRoles?: boolean; write?: boolean } = {},
): Promise<string[] | null> {
  if (user.role === 'super_admin') return null
  // Zapis: bez firm, w których osoba ma tylko podgląd
  const write = opts.write ?? (await isWriteRequest())
  const supabase = createServiceRoleClient()
  const { data } = await allRows(
    supabase
      .from('company_users')
      .select('company_id, role, permissions, companies!inner(deleted_at)')
      .eq('user_id', user.id)
      .is('companies.deleted_at', null),
  )
  return [
    ...new Set(
      (data ?? [])
        .filter(
          (r: { role: string; permissions: string[] | null }) =>
            !isOwnOnlyRole(r.role) &&
            !isAgencyOnly(r.role, r.permissions) &&
            !((opts.withoutViewer || write) && r.role === 'viewer') &&
            (!opts.officeRoles || OFFICE_PANEL_ROLES.includes(r.role)),
        )
        .map((r: { company_id: string }) => r.company_id),
    ),
  ]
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
/**
 * Panel biura: firmy, w których konto biura jest księgową (klienci) albo właścicielem/administratorem (firma biura).
 * Bez ról Fakturzysta, Kadry, Podgląd – z nimi konto biura nie dostaje narzędzi księgowej w cudzej firmie (audyt E-2).
 */
const OFFICE_PANEL_ROLES = ['accountant', 'accountant_admin', 'company_owner', 'company_admin']

/** Firmy (nieusunięte), w których osoba ma rolę księgowej w company_users. */
export async function accountantCompanyIds(userId: string): Promise<string[]> {
  const { data } = await allRows(
    createServiceRoleClient()
      .from('company_users')
      .select('company_id, companies!inner(deleted_at)')
      .eq('user_id', userId)
      .in('role', COMPANY_ACCOUNTANT_ROLES)
      .is('companies.deleted_at', null),
  )
  return [...new Set((data ?? []).map((r: { company_id: string }) => r.company_id))].sort()
}

/** Firmy (nieusunięte), w których osoba jest Właścicielem albo Administratorem (np. przypięcie firmy do biura z linku polecającego). */
export async function ownerAdminCompanyIds(userId: string): Promise<string[]> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('company_id, companies!inner(deleted_at)')
    .eq('user_id', userId)
    .in('role', ['company_owner', 'company_admin'])
    .is('companies.deleted_at', null)
  return [...new Set((data ?? []).map((r: { company_id: string }) => r.company_id))].sort()
}

/** Rola osoby w każdej z podanych firm (company_id → rola); firmy bez wiersza nie ma w wyniku. */
export async function companyRolesForUser(userId: string, companyIds: string[]): Promise<Map<string, string>> {
  if (!companyIds.length) return new Map()
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('company_id, role')
    .eq('user_id', userId)
    .in('company_id', companyIds)
  return new Map((data ?? []).map((r: { company_id: string; role: string }) => [r.company_id, r.role]))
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
/**
 * Panel biura: zakres firm. Z `permission` / `module` / `write` zakres zawęża się do firm, w których osoba ma
 * to uprawnienie i moduł (Dostępy firmy), np. KEDU z PESEL-ami tylko tam, gdzie księgowa ma Kadry (audyt H-06, S3-N03),
 * a zapis tylko tam, gdzie nie ma „Tylko podgląd” i biuro nie jest zawieszone (S2-N02).
 */
export async function requireAccountantPanel(
  opts: PanelScopeOpts = {},
): Promise<Result<{ user: SessionUser; scope: string[] | null }>> {
  const u = await requireUser()
  if (u.error) return u
  // Konto biura (można je założyć samemu) nie dostaje do panelu firm, w których ma tylko „Tylko podgląd”
  if (STAFF_ROLES.has(u.user.role)) {
    const scope = await companyIdsForUser(u.user, { officeRoles: true })
    return { user: u.user, scope: await narrowPanelScope(u.user.id, scope, opts) }
  }
  const ids = await accountantCompanyIds(u.user.id)
  if (!ids.length) return { error: jsonError(403, 'Tylko dla księgowych') }
  return { user: u.user, scope: await narrowPanelScope(u.user.id, ids, opts) }
}

export type PanelScopeOpts = { permission?: Permission; module?: ModuleKey; write?: boolean }

/** Czy wiersze osoby w firmie dają dostęp wg opcji panelu (te same zasady co memberAccess, bez zapytań). */
export function panelRowsAllow(rows: MemberRow[], opts: PanelScopeOpts): boolean {
  const m = strongestMembership(rows)
  if (!m || isOwnOnlyRole(m.role)) return false
  const permissions = effectivePermissions(m.role, m.permissions)
  const level = opts.module ? accessLevelFor(m.role, moduleLevels(m.role, m.permissions), opts.module) : undefined
  if (level === 'none') return false
  if (opts.write && (m.role === 'viewer' || level === 'view')) return false
  if (level === 'view' && opts.permission) return false
  if (!level && opts.permission && !permissions.includes(opts.permission)) return false
  return true
}

export async function narrowPanelScope(userId: string, scope: string[] | null, opts: PanelScopeOpts) {
  // Superadmin (null = wszystkie) i panel bez wymagań – bez zmian
  if (!scope || !scope.length || (!opts.permission && !opts.module && !opts.write)) return scope
  const db = createServiceRoleClient()
  const { data, error } = await rowsIn(scope, part =>
    db.from('company_users').select('company_id, role, permissions').eq('user_id', userId).in('company_id', part),
  )
  // Błąd bazy to nie „brak klientów”: pusta lista wyglądałaby jak biuro bez firm
  if (error) throw new Error(error.message)
  const byCompany = new Map<string, MemberRow[]>()
  for (const r of (data ?? []) as (MemberRow & { company_id: string })[])
    byCompany.set(r.company_id, [...(byCompany.get(r.company_id) ?? []), r])
  const out: string[] = []
  for (const id of scope) {
    const rows = byCompany.get(id) ?? []
    if (!panelRowsAllow(rows, opts)) continue
    if (opts.write && (await suspendedOfficeBlocks(userId, id, rows).catch(() => false))) continue
    out.push(id)
  }
  return out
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
  opts: {
    permission?: Permission
    view?: ViewArea
    module?: ModuleKey
    ownOnly?: boolean
    write?: boolean
    idColumn?: string
    companyColumn?: string
  } = {},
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
  if (!data) return { error: apiError(404, 'not_found') }
  const companyId = (data as unknown as Record<string, string | null>)[col] ?? null
  if (!companyId) {
    if (u.user.role === 'super_admin') {
      return {
        access: {
          user: u.user,
          isSuperAdmin: true,
          role: null,
          permissions: effectivePermissions('company_owner'),
          ownOnly: false,
        },
        companyId,
      }
    }
    return { error: apiError(403, 'forbidden') }
  }
  const g = await requireCompanyAccess(companyId, {
    permission: opts.permission,
    view: opts.view,
    module: opts.module,
    ownOnly: opts.ownOnly,
    write: opts.write,
  })
  if (g.error) return g
  // Listy płac i akta w „Moje dokumenty” tylko z Kadrami, tak samo jak na liście dokumentów
  if (table === 'documents' && (await hiddenHrDocumentIds(g.access, companyId)).has(id))
    return { error: apiError(404, 'not_found') }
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

/** Firmy, w których osoba ma konkretne uprawnienie (nie sam podgląd obszaru), np. 'hr'. */
export async function companyIdsWithPermission(userId: string, permission: Permission): Promise<Set<string>> {
  const { data, error } = await createServiceRoleClient()
    .from('company_users')
    .select('company_id, role, permissions')
    .eq('user_id', userId)
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as { company_id: string; role: string; permissions: string[] | null }[]
  return new Set(
    rows.filter(r => effectivePermissions(r.role, r.permissions).includes(permission)).map(r => r.company_id),
  )
}

/** Czy rekord (dokument / faktura) może zobaczyć lub zmienić osoba z dostępem tylko do własnych rekordów. */
export function ownsRecord(access: CompanyAccess, addedBy: string | null | undefined): boolean {
  return !access.ownOnly || (!!addedBy && addedBy === access.user.id)
}

/**
 * Komunikat, gdy osoba ma w tej firmie wyłączony moduł (albo tylko podgląd, gdy write) – dla ścieżek poza trasami API,
 * np. poleceń na WhatsAppie. null = może działać (także przy błędzie zapytania).
 */
export async function personModuleBlocked(
  companyId: string,
  userId: string,
  module: ModuleKey,
  write = true,
): Promise<string | null> {
  try {
    const { data } = await createServiceRoleClient()
      .from('company_users')
      .select('role, permissions')
      .eq('company_id', companyId)
      .eq('user_id', userId)
    const m = strongestMembership((data ?? []) as { role: string; permissions: string[] | null }[])
    if (!m) return null
    const level = accessLevelFor(m.role, moduleLevels(m.role, m.permissions), module)
    if (level === 'none') return personModuleMessage(module, 'none')
    if (level === 'view' && write) return personModuleMessage(module, 'view')
    return null
  } catch {
    return null
  }
}

/**
 * Firmy (nieusunięte), w których osoba ma tylko rolę „Kadry” – kadry prowadzi ona, a księgowość ktoś inny
 * (Dostępy firmy → „Kadry i księgowość”). Firmy, w których ma też rolę księgowej, właściciela albo
 * administratora, są i tak w Panelu księgowej, więc ich tu nie ma.
 */
export async function hrOnlyCompanies(userId: string): Promise<{ id: string; name: string; nip: string | null }[]> {
  const { data, error } = await createServiceRoleClient()
    .from('company_users')
    .select('company_id, role, companies!inner(id, name, nip, deleted_at)')
    .eq('user_id', userId)
    .is('companies.deleted_at', null)
  if (error) return []
  const rows = (data ?? []) as unknown as {
    company_id: string
    role: string
    companies: { id: string; name: string; nip: string | null }
  }[]
  const full = new Set(rows.filter(r => OFFICE_PANEL_ROLES.includes(r.role)).map(r => r.company_id))
  const out = new Map<string, { id: string; name: string; nip: string | null }>()
  for (const r of rows) {
    if (r.role !== 'hr' || full.has(r.company_id)) continue
    out.set(r.company_id, { id: r.companies.id, name: r.companies.name, nip: r.companies.nip })
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

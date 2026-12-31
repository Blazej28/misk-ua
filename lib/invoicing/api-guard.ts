import { NextResponse } from 'next/server'
import { OFFICE_SUSPENDED_TEXT, requireCompanyAccess, type CompanyAccess } from '@/lib/auth/company-access'
import { SUPERADMIN_CONFIRM_TEXT } from '@/lib/auth/superadmin-audit'
import { isTeamAdminRole, type Permission, type ViewArea } from '@/lib/team'
import type { ModuleKey } from '@/lib/modules'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

/** Zapis wstrzymany (zawieszone biuro, niepotwierdzone wejście obsługi): powód przekazujemy bez zmian. */
async function writeBlockedResponse(error: NextResponse): Promise<NextResponse | null> {
  if (error.status !== 403) return null
  const body = await error
    .clone()
    .json()
    .catch(() => null)
  return body?.error === OFFICE_SUSPENDED_TEXT || body?.error === SUPERADMIN_CONFIRM_TEXT
    ? NextResponse.json({ error: body.error }, { status: 403 })
    : null
}

/**
 * Wspólne sprawdzenie dla tras /api/invoicing/*: zalogowany użytkownik z dostępem do firmy.
 * Zwraca użytkownika albo gotową odpowiedź z błędem.
 */
export async function guardCompany(
  companyId: string | null | undefined,
  permission?: Permission,
  view?: ViewArea,
  module?: ModuleKey,
  /** write: trasa zmienia dane – rola „Tylko podgląd” dostaje 403 (sam obszar `view` ją przepuszcza) */
  write?: boolean,
): Promise<
  | { user: { id: string; role?: string }; access: CompanyAccess; error?: undefined }
  | { user?: undefined; access?: undefined; error: NextResponse }
> {
  // Użytkownik z bazy (usunięte konto = 401), dostęp przez company_users, opcjonalnie uprawnienie
  // z panelu Zespół (np. „Tylko podgląd” nie wystawia faktur).
  // Odczyt też wymaga dostępu do obszaru (domyślnie faktury), np. rola Kadry nie widzi faktur
  const g = await requireCompanyAccess(companyId, {
    permission,
    view: view ?? (permission ? undefined : 'invoices'),
    module,
    write,
  })
  if (g.error) {
    const blocked = write && (await writeBlockedResponse(g.error))
    if (blocked) return { error: blocked }
    const status = g.error.status
    // Wyłączony moduł: przekazujemy jego komunikat (żeby było wiadomo, gdzie go włączyć)
    if (status === 403 && module) {
      const body = await g.error
        .clone()
        .json()
        .catch(() => null)
      if (typeof body?.error === 'string' && /^(Moduł|Модуль|Ви не маєте доступу до модуля)/.test(body.error)) {
        return { error: NextResponse.json({ error: body.error }, { status }) }
      }
    }
    const msg =
      status === 401
        ? 'Zaloguj się ponownie'
        : status === 400
          ? 'Brak company_id'
          : status === 403 && (await isMember(companyId))
            ? 'Nie masz uprawnień do tej operacji'
            : 'Brak dostępu do firmy'
    return { error: NextResponse.json({ error: msg }, { status }) }
  }
  return { user: { id: g.access.user.id, role: g.access.user.role }, access: g.access }
}

/**
 * Ustawienia programu firmy (np. kategorie kosztów) zmienia tylko Właściciel, Administrator firmy albo superadmin.
 */
export async function guardCompanyAdmin(
  companyId: string | null | undefined,
  module?: ModuleKey,
  /** write: false tylko do sprawdzenia, czy pokazać dane administratora (bez zmian w firmie) */
  write = true,
): Promise<{ user: { id: string }; error?: undefined } | { user?: undefined; error: NextResponse }> {
  const g = await requireCompanyAccess(companyId, { module, write })
  if (g.error) {
    const blocked = write && (await writeBlockedResponse(g.error))
    if (blocked) return { error: blocked }
    const status = g.error.status
    if (status === 403 && module) {
      const body = await g.error
        .clone()
        .json()
        .catch(() => null)
      if (typeof body?.error === 'string' && body.error.startsWith('Moduł')) {
        return { error: NextResponse.json({ error: body.error }, { status }) }
      }
    }
    const msg = status === 401 ? 'Zaloguj się ponownie' : status === 400 ? 'Brak company_id' : 'Brak dostępu do firmy'
    return { error: NextResponse.json({ error: msg }, { status }) }
  }
  if (!g.access.isSuperAdmin && !isTeamAdminRole(g.access.role)) {
    return {
      error: NextResponse.json({ error: 'Ustawienia programu zmienia tylko administrator firmy' }, { status: 403 }),
    }
  }
  return { user: { id: g.access.user.id } }
}

async function isMember(companyId: string | null | undefined): Promise<boolean> {
  const g = await requireCompanyAccess(companyId, { write: false })
  return !g.error
}

/** Komunikat dla brakującej tabeli (gdy nie uruchomiono jeszcze SQL 008). */
export function dbError(message: string) {
  // „Ktoś zmienił to w międzyczasie” (wyzwalacz historii, migracja 289): przeglądarka pokaże wybór
  if (message.includes('MISK_CONFLICT|')) return NextResponse.json({ error: message, conflict: true }, { status: 409 })
  return NextResponse.json({ error: safeErrorText(message) }, { status: safeErrorStatus(message) })
}

/**
 * Łączenie firmy z bankiem, odnawianie zgody i odłączanie: tylko Właściciel, Administrator firmy albo superadmin.
 * Księgowa i inne role z dostępem do wyciągów widzą rachunki, operacje i mogą „Odśwież teraz”, ale nie łączą banku.
 */
export async function canManageBankConnections(companyId: string | null | undefined): Promise<boolean> {
  const g = await requireCompanyAccess(companyId)
  if (g.error) return false
  return g.access.isSuperAdmin || isTeamAdminRole(g.access.role)
}

export const BANK_OWNER_ONLY =
  'Połączenie z bankiem zakłada, odnawia i odłącza tylko właściciel albo administrator firmy.'

/**
 * Stan konta (salda rachunków z połączonego banku): Właściciel zawsze, inni z uprawnieniem „Stan konta” (bank_balance)
 * w Dostępach firmy – domyślnie Księgowa tak, Administrator nie. Bez niego operacje pobierają się i rozliczają jak zwykle,
 * tylko salda są ukryte.
 */
export async function canSeeBankBalance(companyId: string | null | undefined): Promise<boolean> {
  const g = await requireCompanyAccess(companyId)
  if (g.error) return false
  return g.access.isSuperAdmin || g.access.role === 'company_owner' || g.access.permissions.includes('bank_balance')
}

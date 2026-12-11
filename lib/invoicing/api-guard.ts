import { NextResponse } from 'next/server'
import { requireCompanyAccess, type CompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole, type Permission, type ViewArea } from '@/lib/team'
import type { ModuleKey } from '@/lib/modules'

/**
 * Wspólne sprawdzenie dla tras /api/invoicing/*: zalogowany użytkownik z dostępem do firmy.
 * Zwraca użytkownika albo gotową odpowiedź z błędem.
 */
export async function guardCompany(
  companyId: string | null | undefined,
  permission?: Permission,
  view?: ViewArea,
  module?: ModuleKey,
): Promise<{ user: { id: string; role?: string }; access: CompanyAccess; error?: undefined } | { user?: undefined; access?: undefined; error: NextResponse }> {
  // Użytkownik z bazy (usunięte konto = 401), dostęp przez company_users, opcjonalnie uprawnienie
  // z panelu Zespół (np. „Tylko podgląd” nie wystawia faktur).
  // Odczyt też wymaga dostępu do obszaru (domyślnie faktury), np. rola Kadry nie widzi faktur
  const g = await requireCompanyAccess(companyId, { permission, view: view ?? (permission ? undefined : 'invoices'), module })
  if (g.error) {
    const status = g.error.status
    // Wyłączony moduł: przekazujemy jego komunikat (żeby było wiadomo, gdzie go włączyć)
    if (status === 403 && module) {
      const body = await g.error.clone().json().catch(() => null)
      if (typeof body?.error === 'string' && /^(Moduł|Модуль|Ви не маєте доступу до модуля)/.test(body.error)) {
        return { error: NextResponse.json({ error: body.error }, { status }) }
      }
    }
    const msg =
      status === 401 ? 'Zaloguj się ponownie' : status === 400 ? 'Brak company_id' : status === 403 && (await isMember(companyId)) ? 'Nie masz uprawnień do tej operacji' : 'Brak dostępu do firmy'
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
): Promise<{ user: { id: string }; error?: undefined } | { user?: undefined; error: NextResponse }> {
  const g = await requireCompanyAccess(companyId, { module })
  if (g.error) {
    const status = g.error.status
    if (status === 403 && module) {
      const body = await g.error.clone().json().catch(() => null)
      if (typeof body?.error === 'string' && body.error.startsWith('Moduł')) {
        return { error: NextResponse.json({ error: body.error }, { status }) }
      }
    }
    const msg = status === 401 ? 'Zaloguj się ponownie' : status === 400 ? 'Brak company_id' : 'Brak dostępu do firmy'
    return { error: NextResponse.json({ error: msg }, { status }) }
  }
  if (!g.access.isSuperAdmin && !isTeamAdminRole(g.access.role)) {
    return { error: NextResponse.json({ error: 'Ustawienia programu zmienia tylko administrator firmy' }, { status: 403 }) }
  }
  return { user: { id: g.access.user.id } }
}

async function isMember(companyId: string | null | undefined): Promise<boolean> {
  const g = await requireCompanyAccess(companyId)
  return !g.error
}

/** Komunikat dla brakującej tabeli (gdy nie uruchomiono jeszcze SQL 008). */
export function dbError(message: string) {
  // „Ktoś zmienił to w międzyczasie” (wyzwalacz historii, migracja 289): przeglądarka pokaże wybór
  if (message.includes('MISK_CONFLICT|')) return NextResponse.json({ error: message, conflict: true }, { status: 409 })
  const missing = /relation .* does not exist|Could not find the table|schema cache/i.test(message)
  return NextResponse.json(
    {
      error: missing
        ? 'Brak tabel fakturowania w bazie. Uruchom w Supabase skrypt scripts/008-etap2-wystawianie-faktur.sql.'
        : message,
    },
    { status: 500 },
  )
}

import { NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole, type Permission, type ViewArea } from '@/lib/team'

/**
 * Wspólne sprawdzenie dla tras /api/invoicing/*: zalogowany użytkownik z dostępem do firmy.
 * Zwraca użytkownika albo gotową odpowiedź z błędem.
 */
export async function guardCompany(
  companyId: string | null | undefined,
  permission?: Permission,
  view?: ViewArea,
): Promise<{ user: { id: string; role?: string }; error?: undefined } | { user?: undefined; error: NextResponse }> {
  // Użytkownik z bazy (usunięte konto = 401), dostęp przez company_users, opcjonalnie uprawnienie
  // z panelu Zespół (np. „Tylko podgląd” nie wystawia faktur).
  // Odczyt też wymaga dostępu do obszaru (domyślnie faktury), np. rola Kadry nie widzi faktur
  const g = await requireCompanyAccess(companyId, { permission, view: view ?? (permission ? undefined : 'invoices') })
  if (g.error) {
    const status = g.error.status
    const msg =
      status === 401 ? 'Zaloguj się ponownie' : status === 400 ? 'Brak company_id' : status === 403 && (await isMember(companyId)) ? 'Nie masz uprawnień do tej operacji' : 'Brak dostępu do firmy'
    return { error: NextResponse.json({ error: msg }, { status }) }
  }
  return { user: { id: g.access.user.id, role: g.access.user.role } }
}

/**
 * Ustawienia programu firmy (np. kategorie kosztów) zmienia tylko Właściciel, Administrator firmy albo superadmin.
 */
export async function guardCompanyAdmin(
  companyId: string | null | undefined,
): Promise<{ user: { id: string }; error?: undefined } | { user?: undefined; error: NextResponse }> {
  const g = await requireCompanyAccess(companyId)
  if (g.error) {
    const status = g.error.status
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

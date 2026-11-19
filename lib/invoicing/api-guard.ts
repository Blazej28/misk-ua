import { NextResponse } from 'next/server'
import { getRequestUser, hasCompanyAccess } from '@/lib/session'

/**
 * Wspólne sprawdzenie dla tras /api/invoicing/*: zalogowany użytkownik z dostępem do firmy.
 * Zwraca użytkownika albo gotową odpowiedź z błędem.
 */
export async function guardCompany(
  companyId: string | null | undefined,
): Promise<{ user: { id: string; role?: string }; error?: undefined } | { user?: undefined; error: NextResponse }> {
  const user = await getRequestUser()
  if (!user) return { error: NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 }) }
  if (!companyId) return { error: NextResponse.json({ error: 'Brak company_id' }, { status: 400 }) }
  if (!(await hasCompanyAccess(user.id, companyId, user.role))) {
    return { error: NextResponse.json({ error: 'Brak dostępu do firmy' }, { status: 403 }) }
  }
  return { user }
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

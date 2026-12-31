import { createServiceRoleClient } from '@/lib/supabase/server'
import { hasSecondStep } from '@/lib/auth/superadmin-2fa'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import type { SessionUser } from '@/lib/session'
import { NextResponse } from 'next/server'

/**
 * Panel „Obsługa programu MiSK” (/nimda/obsluga): firma Goldfish fakturuje wszystkie firmy i biura.
 * Dostęp: superadmin albo osoba z tabeli misk_service_operators (dodaje ją superadmin).
 * Osoba z obsługi widzi listę firm, liczniki zużycia, koszty, marże i stawki, ale nie dane firm
 * (faktury, dokumenty, bank) i nie ma „Widoku jako”.
 * Wymaga 2FA albo klucza dostępu (znów od 30.12.2026, decyzja właściciela po audycie P7-02).
 * Awaryjne wyłączenie: zmienna MISK_SERVICE_PANEL_2FA=off w Vercelu.
 * Wymóg 2FA dla superadmina (lib/auth/superadmin-2fa.ts) działa bez zmian.
 */

const missing = (m: string) => /does not exist|Could not find the table|schema cache/i.test(m)

export async function isServiceOperator(userId: string): Promise<boolean> {
  const { data, error } = await createServiceRoleClient()
    .from('misk_service_operators')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) {
    if (missing(error.message)) return false
    console.error('[service-panel] operators query failed:', error.message)
    return false
  }
  return !!data
}

/** Czy panel obsługi programu wymaga 2FA (domyślnie tak, MISK_SERVICE_PANEL_2FA=off wyłącza). */
export function servicePanelRequires2fa(env: string | undefined = process.env.MISK_SERVICE_PANEL_2FA): boolean {
  if ((process.env.MISK_SUPERADMIN_2FA ?? '').trim().toLowerCase() === 'off') return false
  return (env ?? '').trim().toLowerCase() !== 'off'
}

async function has2fa(userId: string): Promise<boolean> {
  if (!servicePanelRequires2fa()) return true
  const { data } = await createServiceRoleClient().from('users').select('*').eq('id', userId).maybeSingle()
  // Kod z aplikacji albo klucz dostępu (odcisk palca) – lib/auth/superadmin-2fa.ts
  return !!data && hasSecondStep(data)
}

/** Dostęp osoby z obsługi programu dla sesji (pole service_operator w /api/auth/session). */
export async function serviceOperatorFlag(user: SessionUser): Promise<boolean> {
  if (user.role === 'super_admin' || user.previewBy) return false
  return isServiceOperator(user.id)
}

type Result = { error?: undefined; user: SessionUser; superAdmin: boolean } | { error: NextResponse }

/** Superadmin albo osoba z obsługi programu (z 2FA). */
export async function requireServiceAccess(): Promise<Result> {
  const u = await requireUser()
  if (u.error) return u
  if (u.user.role === 'super_admin') return { user: u.user, superAdmin: true }
  if (u.user.previewBy) return { error: jsonError(403, 'Tylko obsługa programu ma dostęp') }
  if (!(await isServiceOperator(u.user.id))) return { error: jsonError(403, 'Tylko obsługa programu ma dostęp') }
  if (!(await has2fa(u.user.id)))
    return {
      // code: ekran /misk pokazuje wtedy od razu włączanie 2FA (app/(dashboard)/misk/layout.tsx)
      error: NextResponse.json(
        {
          success: false,
          error:
            'Panel obsługi programu działa tylko z weryfikacją dwuetapową. Włącz ją w Ustawienia → Zmiana hasła → „Weryfikacja dwuetapowa”.',
          code: 'service_2fa',
        },
        { status: 403 },
      ),
    }
  return { user: u.user, superAdmin: false }
}

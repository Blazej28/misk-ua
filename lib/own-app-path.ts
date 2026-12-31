import { PRIVATE_ACCOUNT_ENABLED } from '@/lib/country/ua/pl-only'
import { landingPath, type LandingUser } from '@/lib/auth/landing'
import { readViewMode } from '@/lib/view-mode'

/** Własny program zalogowanej osoby (poza protokołami): superadmin, biuro, firma, PIT albo dołączenie do firmy. */
export function ownAppPath(u: LandingUser | null | undefined): string {
  if (!u) return '/join'
  if (u.role !== 'super_admin' && !u.superAdminNeeds2fa && u.has_companies === false)
    return PRIVATE_ACCOUNT_ENABLED && u.has_personal ? '/prywatne' : '/join'
  return landingPath({ ...u, protocol_writer: false, investor: false, is_demo: false }, readViewMode())
}

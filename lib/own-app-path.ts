/** Własny program zalogowanej osoby (poza protokołami): superadmin, biuro, firma, PIT albo dołączenie do firmy. */
export function ownAppPath(u: { role?: string; has_companies?: boolean; has_personal?: boolean } | null | undefined): string {
  if (u?.role === 'super_admin') return '/nimda'
  if (u?.role === 'accountant_admin' || u?.role === 'accountant') return '/'
  if (u?.has_companies) return '/client'
  if (u?.has_personal) return '/prywatne'
  return '/join'
}

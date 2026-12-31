import type { CompanyAccess } from '@/lib/auth/company-access'

/** Przegląd formy opodatkowania jest narzędziem księgowej: rola Księgowa / Główna księgowa w firmie albo superadmin. */
export function isReviewAccountant(a: CompanyAccess): boolean {
  if (a.isSuperAdmin) return true
  const roles = a.roles?.length ? a.roles : a.role ? [a.role] : []
  return roles.some(r => r === 'accountant' || r === 'accountant_admin')
}

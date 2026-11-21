import type { CompanyAccess } from '@/lib/auth/company-access'

/** Zobowiązania wpisuje, zatwierdza i wysyła klientowi tylko księgowa firmy (albo superadmin). */
export function isAccountantFor(access: CompanyAccess): boolean {
  if (access.isSuperAdmin) return true
  if (access.role === 'accountant') return true
  return access.user.role === 'accountant' || access.user.role === 'accountant_admin'
}

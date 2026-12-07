import type { CompanyAccess } from '@/lib/auth/company-access'

const COMPANY_ACCOUNTANT_ROLES = new Set(['accountant', 'accountant_admin'])
const OWN_FIRM_ROLES = new Set(['company_owner', 'company_admin'])

/**
 * Zobowiązania, księgi i zamknięcia wpisuje, zatwierdza i wysyła klientowi tylko księgowa firmy (albo superadmin):
 * - rola „Księgowa” w tej firmie (company_users),
 * - albo konto księgowe/biura we WŁASNEJ firmie (właściciel/administrator, np. firma biura rachunkowego).
 * Konto księgowe z inną rolą w cudzej firmie (np. „Tylko podgląd”) nie dostaje narzędzi księgowej (BUG-003).
 */
export function isAccountantFor(access: CompanyAccess): boolean {
  if (access.isSuperAdmin) return true
  if (access.role && COMPANY_ACCOUNTANT_ROLES.has(access.role)) return true
  const accountantAccount = access.user.role === 'accountant' || access.user.role === 'accountant_admin'
  return accountantAccount && !!access.role && OWN_FIRM_ROLES.has(access.role)
}

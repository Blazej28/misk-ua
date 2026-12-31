import type { CompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole } from '@/lib/team'

const COMPANY_ACCOUNTANT_ROLES = new Set(['accountant', 'accountant_admin'])
const OWN_FIRM_ROLES = new Set(['company_owner', 'company_admin'])

/**
 * Zobowiązania, księgi i zamknięcia wpisuje, zatwierdza i wysyła klientowi tylko księgowa firmy (albo superadmin):
 * - rola „Księgowa” w tej firmie (company_users), także obok roli Właściciela tej samej osoby,
 * - albo konto księgowe/biura we WŁASNEJ firmie (właściciel/administrator, np. firma biura rachunkowego).
 * Konto księgowe z inną rolą w cudzej firmie (np. „Tylko podgląd”) nie dostaje narzędzi księgowej (BUG-003).
 */
export function isAccountantFor(access: CompanyAccess): boolean {
  if (access.isSuperAdmin) return true
  if (access.role && COMPANY_ACCOUNTANT_ROLES.has(access.role)) return true
  // Ta sama osoba bywa w firmie Właścicielem i Księgową naraz (najsilniejsza rola to Właściciel) – rola Księgowa wystarcza
  if (access.roles?.some(r => COMPANY_ACCOUNTANT_ROLES.has(r))) return true
  const accountantAccount = access.user.role === 'accountant' || access.user.role === 'accountant_admin'
  return accountantAccount && !!access.role && OWN_FIRM_ROLES.has(access.role)
}

/** Roczne zeznanie właściciela: Właściciel, Administrator i księgowa firmy (audyt P3-02). */
export function canSeeAnnualPit(access: CompanyAccess): boolean {
  return isAccountantFor(access) || isTeamAdminRole(access.role)
}
export const ANNUAL_PIT_DENIED = 'Roczne zeznanie widzi tylko właściciel, administrator i księgowa firmy.'

/**
 * Główna księgowa: może ponownie otworzyć zamknięty rok (z powodem zapisanym w historii zmian ksiąg).
 * Superadmin, konto „Administrator biura” z dostępem księgowej do firmy albo księgowa firmy
 * z uprawnieniem „chief_accountant” (Główna księgowa w Dostępach firmy).
 */
export function isChiefAccountantFor(access: CompanyAccess): boolean {
  if (access.isSuperAdmin) return true
  if (!isAccountantFor(access)) return false
  if (access.user.role === 'accountant_admin') return true
  // Właściciel, który jest też Księgową: liczy się uprawnienie zaznaczone przy jego roli Księgowa
  return (
    (access.permissions as readonly string[]).includes('chief_accountant') ||
    !!access.accountantPermissions?.includes('chief_accountant')
  )
}

/**
 * Informację o zobowiązaniach podatkowych (PDF) zamienia na zobowiązania wysłane klientowi tylko księgowa firmy
 * albo właściciel/administrator (firma z księgową spoza MiSK wgrywa jej PDF sama). Samo „Finanse” + „Dokumenty”
 * nie wystarcza (H-09, S-01): plik od innej osoby zostaje w dokumentach, a kwoty odczytuje księgowa albo właściciel
 * przyciskiem w „Podatki i ZUS”.
 */
export function canImportTaxInfo(access: CompanyAccess): boolean {
  return isAccountantFor(access) || isTeamAdminRole(access.role)
}

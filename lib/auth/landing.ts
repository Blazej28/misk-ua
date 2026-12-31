import { PRIVATE_ACCOUNT_ENABLED } from '@/lib/country/ua/pl-only'
import { canUseAccountantMode, type ViewMode } from '@/lib/view-mode'

/**
 * Jeden wspólny wybór panelu po zalogowaniu i trybu startowego (BUG-003).
 *
 * Role i ich panele:
 * - superadmin → Panel superadmina (/nimda),
 * - księgowa (konto księgowe, biuro albo rola „Księgowa” w firmie klienta) → Panel księgowej (/),
 * - właściciel, administrator, kadry, fakturzysta, podgląd → Panel klienta (/client),
 * - pracownik → Panel klienta, który sam przekierowuje na „Moje dokumenty”.
 *
 * Osoba, która jest księgową, a we własnej firmie właścicielem (np. biuro rachunkowe), dostaje
 * tryb, który sama wybrała ostatnio na tym urządzeniu; bez wyboru: księgowa z kontem księgowym → Panel księgowej,
 * klient, który jest też księgową w jednej firmie → Panel klienta.
 * Księgowa bez żadnej firmy jako klient zawsze startuje w Panelu księgowej.
 */

export interface LandingUser {
  role?: string | null
  has_companies?: boolean
  /** Ma rolę księgowej w którejś firmie (company_users). */
  company_accountant?: boolean
  /** Ma w którejś firmie rolę inną niż księgowa (właściciel, administrator, pracownik…). undefined = nie wiadomo. */
  client_companies?: boolean
  is_demo?: boolean
  protocol_writer?: boolean
  /** Udziałowiec z dostępem do Panelu inwestora */
  investor?: boolean
  has_personal?: boolean
  /** Superadmin bez 2FA: rola działa jak zwykła, ale panel superadmina pokazuje mu ekran włączenia 2FA. */
  superAdminNeeds2fa?: boolean
}

const ACCOUNTANT_ACCOUNT_ROLES = new Set(['accountant', 'accountant_admin', 'super_admin'])

export function isAccountantAccount(role: string | null | undefined): boolean {
  return ACCOUNTANT_ACCOUNT_ROLES.has(role ?? '')
}

/** Księgowa, która nie ma żadnej firmy „jako klient”: Panel klienta nie jest jej panelem. */
export function isAccountantOnly(u: LandingUser): boolean {
  if (!canUseAccountantMode(u.role, u.company_accountant)) return false
  return u.client_companies === false
}

/** Tryb startowy panelu. preferred = wybór zapamiętany dla TEGO konta na tym urządzeniu. */
export function defaultViewMode(u: LandingUser, preferred: ViewMode | null): ViewMode {
  if (!canUseAccountantMode(u.role, u.company_accountant)) return 'client'
  if (isAccountantOnly(u)) return 'accountant'
  if (preferred) return preferred
  return isAccountantAccount(u.role) ? 'accountant' : 'client'
}

/** Adres po zalogowaniu (bez parametru ?next). */
export function landingPath(u: LandingUser, preferred: ViewMode | null): string {
  const superAdmin = u.role === 'super_admin'
  // Superadmin bez 2FA: ekran włączenia 2FA w /nimda (konto bez firm nie doszłoby do Ustawień, tylko do „Dołącz do firmy”)
  if (u.superAdminNeeds2fa) return '/nimda'
  // Protokolant bez własnej firmy: od razu jego panel protokołów
  if (u.protocol_writer && u.has_companies === false && !superAdmin) return '/protokolant'
  // Inwestor bez własnej roli w żadnej firmie: od razu Panel inwestora
  if (u.investor && u.has_companies === false && !superAdmin) return '/inwestor'
  if (u.is_demo && u.has_companies === false) return '/demo'
  if (!superAdmin && u.has_companies === false) return PRIVATE_ACCOUNT_ENABLED && u.has_personal ? '/prywatne' : '/join'
  if (superAdmin) return '/nimda'
  return defaultViewMode(u, preferred) === 'accountant' ? '/' : '/client'
}

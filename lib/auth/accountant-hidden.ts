/**
 * Moduły użytkowe właściciela firmy, których Księgowa (rola accountant / accountant_admin w company_users)
 * w ogóle nie widzi w firmie klienta: ani w menu, ani na stronie, ani w API.
 * Właściciel, Administrator, inne role i superadmin widzą je jak dotąd.
 * Rola konta (users.role) nie ma znaczenia: liczy się rola w danej firmie.
 */
import { moduleForPath, type ModuleKey } from '@/lib/modules'

export const ACCOUNTANT_HIDDEN_MODULES: readonly ModuleKey[] = [
  'offers', // Oferty, zamówienia, Protokoły odbioru, Cennik usług (kalkulacja)
  'site_workers', // Pracownicy na budowach
  'site_protocols', // Protokoły odbioru robót
  'tire_storage', // Przechowalnia opon
  'vehicle_history', // Historia pojazdów (detailing)
  'service_orders', // Zlecenia serwisowe (warsztat)
  'passes', // Karnety i pakiety usług
  'work_agency', // Agencja pracy: kandydaci i zamówienia firm (zatrudnione osoby księgowa widzi w Kadrach)
  'recipes', // Receptury i koszt dania
  'rentals', // Najem lokali i rozliczanie mediów
  'equipment_rental', // Wypożyczalnia sprzętu
  'fuel_cards', // Karty paliwowe
  'job_time', // Czas pracy na zleceniach
  'complaints', // Gwarancje i reklamacje (sklep)
  'bookings', // Wizyty i rezerwacje
  'product_cards', // Karty produktów
  'nonconformities', // Niezgodności i reklamacje
]

/** Rola księgowej w firmie klienta. */
export function isCompanyAccountantRole(role: string | null | undefined): boolean {
  return role === 'accountant' || role === 'accountant_admin'
}

export function isAccountantHiddenModule(module: ModuleKey | null | undefined): boolean {
  return !!module && ACCOUNTANT_HIDDEN_MODULES.includes(module)
}

/** Księgowa nie ma dostępu do tego modułu w tej firmie. */
export function accountantBlockedModule(
  role: string | null | undefined,
  module: ModuleKey | null | undefined,
): boolean {
  return isCompanyAccountantRole(role) && isAccountantHiddenModule(module)
}

/** Strona modułu właściciela (także Cennik usług i produktów, który nie ma własnego modułu). */
export function isOwnerToolPath(pathname: string): boolean {
  const path = pathname.split('?')[0]
  if (path === '/invoices/price-list' || path.startsWith('/invoices/price-list/')) return true
  return isAccountantHiddenModule(moduleForPath(path))
}

export const ACCOUNTANT_HIDDEN_MESSAGE = 'Модуль є інструментом власника фірми – бухгалтер не має до нього доступу'

/**
 * Ekrany panelu biura rachunkowego (dane wielu klientów naraz). Serwer odpowiada na nie 403
 * („Tylko dla księgowych”) każdemu, kto nie jest księgową; ekran zamiast mylącego „Brak terminów”
 * mówi wtedy, że jest dla biura (audyt 18.12.2026 UX-R3-01).
 */
export const OFFICE_ONLY_PATHS = [
  '/moj-dzien',
  '/kalendarz',
  '/jpk-klientow',
  '/tax-obligations/klienci',
  '/companies/zus',
  '/companies/statusy',
  '/companies/do-zrobienia',
  '/companies/ksef',
  '/companies/komunikaty',
  '/companies/forma-opodatkowania',
  '/companies/czas-pracy',
  '/biuro',
  '/checklists',
  '/ai-center',
] as const

/** Czy adres to ekran panelu biura (dokładnie albo podstrona). */
export function isOfficeOnlyPath(pathname: string): boolean {
  const p = pathname.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  return OFFICE_ONLY_PATHS.some(o => p === o || p.startsWith(`${o}/`))
}

const STAFF_ROLES = new Set(['super_admin', 'accountant', 'accountant_admin'])

/** Konto z dostępem do panelu biura: konto księgowe/superadmin albo księgowa w co najmniej jednej firmie. */
export function hasOfficePanel(
  user: { role?: string | null; company_accountant?: boolean; accountant_company_ids?: string[] | null } | null,
): boolean {
  if (!user) return false
  return (
    STAFF_ROLES.has(String(user.role)) || !!user.company_accountant || (user.accountant_company_ids?.length ?? 0) > 0
  )
}

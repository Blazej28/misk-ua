/**
 * Zapamiętany tryb panelu (księgowa / użytkownik) w tej przeglądarce, żeby przełączanie
 * trybów działało bez wylogowania i przetrwało odświeżenie strony oraz wyjście z Panelu superadmina.
 * To tylko wybór widoku: uprawnienia i tak sprawdza serwer po roli z bazy.
 */
export type ViewMode = 'accountant' | 'client'

const KEY = 'sk_view_mode'

export function readViewMode(): ViewMode | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'accountant' || v === 'client' ? v : null
  } catch {
    return null
  }
}

export function writeViewMode(mode: ViewMode) {
  try {
    localStorage.setItem(KEY, mode)
  } catch {
    /* prywatne okno: tryb wróci do domyślnego po odświeżeniu */
  }
}

/**
 * Czy wolno używać trybu księgowej: rola konta (księgowa, biuro, superadmin)
 * albo rola księgowej w którejś firmie (companyAccountant z /api/auth/session).
 */
export function canUseAccountantMode(role: string | null | undefined, companyAccountant?: boolean): boolean {
  return role === 'accountant' || role === 'accountant_admin' || role === 'super_admin' || !!companyAccountant
}

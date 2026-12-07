/**
 * Zapamiętany tryb panelu (księgowa / użytkownik) w tej przeglądarce, żeby przełączanie
 * trybów działało bez wylogowania i przetrwało odświeżenie strony oraz wyjście z Panelu superadmina.
 * To tylko wybór widoku: uprawnienia i tak sprawdza serwer po roli z bazy.
 *
 * Wybór jest zapamiętywany OSOBNO dla każdego konta (klucz z id użytkownika). Wcześniej jeden wspólny
 * klucz sprawiał, że księgowa logująca się na komputerze, na którym wcześniej pracował klient
 * (albo ona sama zajrzała do Panelu klienta), dostawała po zalogowaniu Panel klienta (BUG-003).
 */
export type ViewMode = 'accountant' | 'client'

const LEGACY_KEY = 'sk_view_mode'
const KEY_PREFIX = 'sk_view_mode:'

let boundUserId: string | null = null

/** Wiąże zapis trybu z zalogowanym kontem (wołane przy logowaniu i odczycie sesji). Usuwa stary, wspólny klucz. */
export function bindViewModeUser(userId: string | null | undefined) {
  boundUserId = userId || null
  try {
    localStorage.removeItem(LEGACY_KEY)
  } catch {
    /* prywatne okno */
  }
}

export function viewModeKey(userId: string | null | undefined): string | null {
  return userId ? KEY_PREFIX + userId : null
}

export function readViewMode(userId: string | null | undefined = boundUserId): ViewMode | null {
  const key = viewModeKey(userId)
  if (!key) return null
  try {
    const v = localStorage.getItem(key)
    return v === 'accountant' || v === 'client' ? v : null
  } catch {
    return null
  }
}

export function writeViewMode(mode: ViewMode, userId: string | null | undefined = boundUserId) {
  const key = viewModeKey(userId)
  if (!key) return
  try {
    localStorage.setItem(key, mode)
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

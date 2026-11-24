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

/**
 * „Podgląd jako klient”: księgowa ogląda aplikację tak, jak widzi ją właściciel firmy
 * (pełne menu klienta), żeby pokazać ją swoim klientom. To tylko podgląd:
 * - nie daje żadnych nowych uprawnień (serwer nadal sprawdza rolę księgowej),
 * - sekcje, do których księgowa nie ma dostępu, są w menu, ale zablokowane,
 * - zapisy są wstrzymane w przeglądarce (patrz isPreviewWriteBlocked).
 * Zapamiętany tylko w tej karcie (sessionStorage), więc po zamknięciu karty znika.
 */
const PREVIEW_KEY = 'sk_client_preview'

export function readClientPreview(): boolean {
  try {
    return sessionStorage.getItem(PREVIEW_KEY) === '1'
  } catch {
    return false
  }
}

export function writeClientPreview(on: boolean) {
  try {
    if (on) sessionStorage.setItem(PREVIEW_KEY, '1')
    else sessionStorage.removeItem(PREVIEW_KEY)
  } catch {
    /* prywatne okno: podgląd trwa do odświeżenia strony */
  }
}

/**
 * Czy w podglądzie wstrzymać to zapytanie. Blokujemy wszystko, co zapisuje dane:
 * metody inne niż GET/HEAD/OPTIONS do API aplikacji oraz do bazy i plików Supabase.
 * Przepuszczamy logowanie i odświeżanie sesji, żeby podgląd nie wylogowywał.
 */
export function isPreviewWriteBlocked(url: string, method: string | undefined): boolean {
  const m = (method || 'GET').toUpperCase()
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false
  let path: string
  try {
    path = new URL(url, 'http://localhost').pathname
  } catch {
    return false
  }
  if (path.startsWith('/api/')) {
    // Dziennik wejść superadmina musi się zapisać także w podglądzie
    return !path.startsWith('/api/auth/') && path !== '/api/nimda/company-access'
  }
  // Bezpośrednie zapisy z przeglądarki do Supabase (pliki, tabele). Sesja (/auth/v1) przechodzi.
  return path.startsWith('/storage/v1/') || (path.startsWith('/rest/v1/') && !path.startsWith('/rest/v1/rpc/'))
}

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

const ACCOUNTANT_ACCOUNT_ROLES = new Set(['accountant', 'accountant_admin', 'super_admin'])

/**
 * Czy pokazać „Tryb księgowej” w przełączniku przy tej firmie:
 * konto księgowe/biuro/superadmin – zawsze; osoba z kontem „client” – tylko gdy jest księgową
 * w AKTUALNIE wybranej firmie. Właściciel firmy, w której nie jest księgową, nie widzi przełącznika wcale.
 * companyId === undefined = brak kontekstu firmy (np. panel protokolanta): wystarczy rola księgowej gdziekolwiek.
 * Brak listy firm (stara sesja sprzed zmiany) = jak dawniej, rola księgowej gdziekolwiek.
 */
export function canUseAccountantModeIn(
  user: { role?: string | null; company_accountant?: boolean; accountant_company_ids?: string[] } | null | undefined,
  companyId: string | null | undefined,
): boolean {
  if (!user) return false
  if (ACCOUNTANT_ACCOUNT_ROLES.has(user.role ?? '')) return true
  if (!user.company_accountant) return false
  const ids = user.accountant_company_ids
  if (!ids || companyId === undefined) return true
  return !!companyId && ids.includes(companyId)
}

/**
 * Lista firm w Trybie księgowej: tylko firmy, w których osoba ma rolę księgowej.
 * Superadmin widzi wszystkie; konto księgowe bez żadnego przypisania księgowej – pełna lista (jak dotąd).
 */
export function companiesForViewMode<T extends { id: string }>(
  companies: T[],
  mode: ViewMode,
  user: { role?: string | null; accountant_company_ids?: string[] } | null | undefined,
): T[] {
  if (mode !== 'accountant' || !user || user.role === 'super_admin') return companies
  const ids = user.accountant_company_ids
  if (!ids || ids.length === 0) return companies
  const set = new Set(ids)
  return companies.filter(c => set.has(c.id))
}

/**
 * Świeże przełączenie trybu przełącznikiem. Strona, z której wychodzimy (np. Panel klienta, który sam
 * wraca do trybu użytkownika), nie może cofnąć wyboru, zanim nowa strona się otworzy – inaczej
 * „Tryb księgowej” nic nie robił, a strona przeładowywała się na próżno.
 */
let switchMark: { mode: ViewMode; at: number } | null = null

export function markViewModeSwitch(mode: ViewMode) {
  switchMark = { mode, at: Date.now() }
}

export function isSwitchingViewMode(mode: ViewMode): boolean {
  return !!switchMark && switchMark.mode === mode && Date.now() - switchMark.at < 5000
}

/**
 * Czy wybór firmy wymaga przejścia do Trybu użytkownika. W Trybie księgowej lista w nagłówku ma tylko
 * firmy, w których osoba jest księgową; własna firma (Właściciel) spoza tej listy byłaby od razu cofnięta
 * przez kontekst do pierwszej firmy księgowej – firma „nie przełączała się”, mimo komunikatu o zmianie.
 */
export function needsClientModeFor(
  companyId: string,
  mode: ViewMode,
  headerCompanies: { id: string }[],
  user: { role?: string | null; accountant_company_ids?: string[] } | null | undefined,
): boolean {
  if (mode !== 'accountant') return false
  if (headerCompanies.some(c => c.id === companyId)) return false
  return companiesForViewMode([{ id: companyId }], mode, user).length === 0
}

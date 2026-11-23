/**
 * Ostatnio wybrana firma zapamiętana w tej przeglądarce (osobno dla każdego konta),
 * żeby po odświeżeniu strony nie wracać do pierwszej firmy z listy.
 * To tylko wybór widoku: dostęp do danych firmy i tak sprawdza serwer.
 *
 * Zapis idzie do ciasteczka i do localStorage. Ciasteczko jest głównym miejscem, bo localStorage
 * bywa pełny (aplikacja trzyma tam dużą kopię danych) i wtedy zapis tam po cichu się nie udaje.
 */
const keyFor = (userId: string) => `sk_active_company_${userId}`
const ONE_YEAR = 60 * 60 * 24 * 365

function readCookie(name: string): string | null {
  try {
    const prefix = `${name}=`
    for (const part of document.cookie.split(';')) {
      const p = part.trim()
      if (p.startsWith(prefix)) return decodeURIComponent(p.slice(prefix.length)) || null
    }
  } catch {
    /* brak dostępu do ciasteczek */
  }
  return null
}

export function readActiveCompanyId(userId: string): string | null {
  const fromCookie = readCookie(keyFor(userId))
  if (fromCookie) return fromCookie
  try {
    return localStorage.getItem(keyFor(userId))
  } catch {
    return null
  }
}

export function writeActiveCompanyId(userId: string, companyId: string) {
  try {
    const secure = location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${keyFor(userId)}=${encodeURIComponent(companyId)}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax${secure}`
  } catch {
    /* brak dostępu do ciasteczek */
  }
  try {
    localStorage.setItem(keyFor(userId), companyId)
  } catch {
    /* pełny localStorage albo prywatne okno: zostaje ciasteczko */
  }
}

/**
 * Którą firmę pokazać: zapamiętaną, jeśli użytkownik wciąż ma do niej dostęp,
 * w przeciwnym razie pierwszą z listy.
 */
export function pickActiveCompany<T extends { id: string }>(companies: T[], rememberedId: string | null): T | null {
  if (companies.length === 0) return null
  return (rememberedId && companies.find((c) => c.id === rememberedId)) || companies[0]
}

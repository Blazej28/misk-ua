/**
 * Ostatnio wybrana firma zapamiętana w tej przeglądarce (osobno dla każdego konta),
 * żeby po odświeżeniu strony nie wracać do pierwszej firmy z listy.
 * To tylko wybór widoku: dostęp do danych firmy i tak sprawdza serwer.
 */
const keyFor = (userId: string) => `sk_active_company_${userId}`

export function readActiveCompanyId(userId: string): string | null {
  try {
    return localStorage.getItem(keyFor(userId))
  } catch {
    return null
  }
}

export function writeActiveCompanyId(userId: string, companyId: string) {
  try {
    localStorage.setItem(keyFor(userId), companyId)
  } catch {
    /* prywatne okno: po odświeżeniu wróci pierwsza firma */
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

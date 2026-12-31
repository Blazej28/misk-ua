/** Potwierdzone wejścia superadmina do cudzych firm, zapamiętane w tej karcie przeglądarki (12 h, jak na serwerze). */
const key = (companyId: string) => `sk_sa_access_${companyId}`

export function supportAccessConfirmed(companyId: string): boolean {
  try {
    return Date.now() - Number(sessionStorage.getItem(key(companyId)) || 0) < 12 * 3600_000 - 60_000
  } catch {
    return false
  }
}

export function markSupportAccess(companyId: string) {
  try {
    sessionStorage.setItem(key(companyId), String(Date.now()))
  } catch {
    /* prywatne okno: zapytamy przy następnym wejściu */
  }
}

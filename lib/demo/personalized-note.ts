/** Podsumowanie ostatniej personalizacji demo (pokazuje je pasek demo po przeładowaniu strony). */
export interface PersonalizedNote {
  features: string[]
  missing: string[]
  color: string | null
  /** Opis firmy, z którego dobraliśmy pakiet */
  needs?: string
}

const key = (companyId: string) => `miska-personalized:${companyId}`

export function rememberPersonalized(companyId: string, note: PersonalizedNote) {
  try {
    sessionStorage.setItem(key(companyId), JSON.stringify(note))
  } catch {
    /* brak dostępu do pamięci przeglądarki */
  }
}

export function readPersonalized(companyId: string): PersonalizedNote | null {
  try {
    const raw = sessionStorage.getItem(key(companyId))
    return raw ? (JSON.parse(raw) as PersonalizedNote) : null
  } catch {
    return null
  }
}

export function forgetPersonalized(companyId: string) {
  try {
    sessionStorage.removeItem(key(companyId))
  } catch {
    /* nic */
  }
}

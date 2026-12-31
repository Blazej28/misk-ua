/**
 * Który formularz rejestracji pokazać na /register.
 *
 * 19.12.2026: osoby z Facebooka (wszystkie z telefonu) otwierały /register i wychodziły, nie dotykając żadnego pola.
 * Tego dnia wdrożono krótki formularz („prosty”: imię, e-mail, hasło, NIP), ale właściciel wolał wrócić do pełnego
 * (telefon i „Powtórz hasło” są potrzebne) – bez REGON/KRS/adresu, z wyborem Firma / Biuro rachunkowe. Domyślny jest
 * więc znów pełny; krótki zostaje pod ?formularz=prosty (wystarczy zmienić REGISTER_FORM_DEFAULT na 'prosty').
 *
 * Pełny formularz zawsze dostają: zaproszenia do firmy / protokolanta (?next=, ?invite=) i link księgowej (?ref=).
 * Adres ?formularz=pelny albo ?formularz=prosty wymusza wersję (porównanie, testy).
 */
export type RegisterFormVariant = 'prosty' | 'pelny'

export const REGISTER_FORM_DEFAULT: RegisterFormVariant = 'pelny'

export function pickRegisterForm(
  params: { get(name: string): string | null },
  fallback: RegisterFormVariant = REGISTER_FORM_DEFAULT,
): RegisterFormVariant {
  if (params.get('next') || params.get('invite') || params.get('ref')) return 'pelny'
  const forced = params.get('formularz')
  if (forced === 'pelny' || forced === 'prosty') return forced
  return fallback
}

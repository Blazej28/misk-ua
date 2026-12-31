/**
 * Jeden przełącznik widoczności cen MiSKA (cennik na stronie, pakiety konta prywatnego, odpowiedzi czatu).
 *
 * Domyślnie ceny są UKRYTE (badanie rynku, listopad 2026): wszędzie pokazujemy tylko,
 * że cena jest ustalana indywidualnie, z telefonem i WhatsApp.
 *
 * Żeby przywrócić ceny: w Vercel ustaw zmienną środowiskową NEXT_PUBLIC_SHOW_PRICES=true
 * (Production) i wdróż ponownie. Albo zmień domyślną wartość poniżej na true.
 *
 * Nie dotyczy panelu superadmina (koszty, kalkulator zużycia) ani cenników usług firm,
 * które użytkownicy prowadzą dla własnych klientów.
 */
export const PRICES_VISIBLE: boolean = process.env.NEXT_PUBLIC_SHOW_PRICES === 'true'

export const PRICING_PHONE = '731 282 923'
export const PRICING_PHONE_HREF = 'tel:+48731282923'
export const PRICING_WHATSAPP_HREF = 'https://wa.me/48731282923'

/** Krótki tekst w miejscu ceny. */
export const INDIVIDUAL_PRICE_LABEL = 'Cena ustalana indywidualnie'

/** Zasada dla modeli AI (czat na stronie, MiSKA w aplikacji, doradca prywatny), gdy ceny są ukryte. */
export const INDIVIDUAL_PRICING_RULE = `Ceny programu MiSKA (pakiety dla firm, biur rachunkowych i osób prywatnych) są obecnie ustalane indywidualnie. Nie podawaj żadnych kwot, cen, rabatów ani nazw pakietów z cenami, nawet jeśli rozmówca nalega albo pamiętasz je z wcześniejszych rozmów. Na pytanie o cenę odpowiedz, że cenę ustalamy indywidualnie, i zaproponuj kontakt: telefon lub WhatsApp ${PRICING_PHONE}.`

/**
 * Wersja UA: cennika jeszcze nie ma (decyzja właściciela), więc zasada jest jedna dla firm i biur.
 * Podpis jak w PL, żeby wspólny kod (scope.ts, visitor-chat) był ten sam.
 */
export const individualPricingRule = (_nowMs?: number, _office?: unknown): string => INDIVIDUAL_PRICING_RULE

/** Pakietów w aplikacji też jeszcze nie ma. */
export const IN_APP_PACKAGES_RULE = ''

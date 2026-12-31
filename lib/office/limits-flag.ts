/**
 * Karta „Limity w [rok] r.” (Panel klienta, karta firmy) i „Limity roczne klientów” (Panel księgowej)
 * – ukryta. Kod, API i ustawienia progów zostają bez zmian.
 *
 * Włączenie z powrotem: w Vercelu zmienna NEXT_PUBLIC_LIMITS_CARD=true (i nowy build)
 * albo zmiana domyślnej wartości poniżej. Razem z kartą wraca opis w wiedzy MiSKi
 * (lib/si-msk/app-guide.ts → LIMITS_GUIDE) i dane limitów w kontekście MiSKi.
 *
 * Do czasu włączenia Panel klienta pokazuje limity dyskretnie (components/office/limits-card.tsx → DiscreetLimits):
 * zwolnienie z VAT 240 000 zł i mały podatnik, a pozostałe tylko blisko progu.
 */
export const LIMITS_CARD_ENABLED = process.env.NEXT_PUBLIC_LIMITS_CARD === 'true'

/**
 * Karta „Limity w [rok] r.” (Panel klienta) i „Limity roczne klientów” (Panel księgowej)
 * – TYMCZASOWO UKRYTA (7.12.2026). Kod, API i ustawienia progów zostają bez zmian.
 *
 * Włączenie z powrotem: w Vercelu zmienna NEXT_PUBLIC_LIMITS_CARD=true (i nowy build)
 * albo zmiana domyślnej wartości poniżej. Razem z kartą wraca opis w wiedzy MiSKI
 * (lib/si-msk/app-guide.ts → LIMITS_GUIDE).
 *
 * Do zrobienia przed włączeniem: rozszerzyć kartę m.in. o limit zwolnienia z VAT 200 000 zł rocznie.
 */
export const LIMITS_CARD_ENABLED = process.env.NEXT_PUBLIC_LIMITS_CARD === 'true'

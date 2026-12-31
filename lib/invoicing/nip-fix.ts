/** Przyczyna korekty do zera przy błędnym NIP nabywcy (po niej nowa faktura z prawidłowym NIP w tym samym okresie VAT). */
export const NIP_FIX_REASON = 'Błędny NIP nabywcy – korekta do zera, faktura wystawiona ponownie z prawidłowym NIP'

/** Gotowe przyczyny korekty z przycisków „Szybki wybór”, które oznaczają pomyłkę w pierwotnej fakturze. */
export const MISTAKE_REASON = 'Faktura wystawiona pomyłkowo'
export const PRICE_MISTAKE_REASON = 'Pomyłka w cenie'
export const QUANTITY_MISTAKE_REASON = 'Pomyłka w ilości'
export const RATE_MISTAKE_REASON = 'Pomyłka w stawce VAT'

const MISTAKES = [NIP_FIX_REASON, MISTAKE_REASON, PRICE_MISTAKE_REASON, QUANTITY_MISTAKE_REASON, RATE_MISTAKE_REASON]

/** Korekta błędu (a nie zwrotu, rabatu albo późniejszej zmiany umowy) – rozpoznajemy tylko gotowe przyczyny. */
export const isMistakeReason = (reason: unknown): boolean => MISTAKES.includes(String(reason ?? '').trim())

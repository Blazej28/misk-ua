/**
 * Moduł „Komunikacja z klientami” (wiadomości firmy do JEJ klientów: WhatsApp, SMS, e-mail, własny numer nadawcy)
 * jest schowany. Kod i dane zostają.
 * Ponowne włączenie: zmienna środowiskowa NEXT_PUBLIC_CLIENT_COMM_ENABLED=1 w Vercel (i redeploy),
 * a potem przywrócenie wpisów w lib/si-msk/app-guide.ts i lib/marketing/features.ts.
 * Rozmowy z MiSKą i z księgową (numer MiSKi) działają bez zmian.
 */
export const CLIENT_COMM_ENABLED = process.env.NEXT_PUBLIC_CLIENT_COMM_ENABLED === '1'

/** Klucz API CEIDG (dane.biznes.gov.pl) wspólny dla wszystkich miejsc, które pytają CEIDG. */

/** Sam token: bez spacji, cudzysłowów i przedrostka „Bearer” wklejonych razem z kluczem (CEIDG odpowiada na nie 401). */
export function cleanCeidgToken(raw: string | undefined | null): string {
  return (raw ?? '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim()
}

export const ceidgToken = () => cleanCeidgToken(process.env.CEIDG_API_TOKEN)

/** Komunikat dla użytkownika przy błędzie HTTP z CEIDG. */
export function ceidgErrorText(status: number): string {
  if (status === 401 || status === 403)
    return 'CEIDG chwilowo niedostępny: rejestr odrzucił klucz dostępu MiSK. To nie jest błąd w danych firmy, zapisane kody PKD zostają bez zmian.'
  if (status === 429) return 'CEIDG przyjął za dużo zapytań naraz. Spróbuj ponownie za kilka minut.'
  return `CEIDG chwilowo nie odpowiada (błąd ${status}). Spróbuj ponownie później.`
}

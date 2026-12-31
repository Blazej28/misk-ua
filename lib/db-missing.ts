/** Brak tabeli w bazie (skrypt SQL jeszcze nieuruchomiony). */
export function isMissingTable(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    /does not exist|Could not find the table/i.test(err.message ?? '')
  )
}

/**
 * Brak funkcji SQL: kod wszedł na produkcję chwilę przed migracją (PostgREST PGRST202, Postgres 42883).
 * Wołający robi wtedy to, co przed migracją – funkcja nie zdążyła niczego zapisać.
 */
export function isMissingFunction(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  return err.code === 'PGRST202' || err.code === '42883' || /could not find the function/i.test(err.message ?? '')
}

/**
 * Przerywa, gdy odczyt się nie udał: bez tego awaria bazy wygląda jak „brak danych” i liczy podatek, listę osób albo
 * wpłaty od zera (audyt 29.12.2026, PERF-04, PERF-05, PERF-08). Brak tabeli lub kolumny (starsza baza) nie przerywa.
 */
export function assertRead(
  what: string,
  ...results: ({ error?: { code?: string; message?: string } | null } | null | undefined)[]
): void {
  for (const r of results) {
    if (!r?.error || isMissingTable(r.error)) continue
    console.error(`[odczyt] ${what}:`, r.error.message)
    throw Object.assign(new Error(`Nie udało się odczytać danych (${what}). Spróbuj ponownie za chwilę.`), {
      code: r.error.code,
    })
  }
}

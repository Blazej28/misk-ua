/**
 * Odczyty, przy których błąd bazy nie może wyglądać jak „brak danych” (audyt A-10).
 *
 * - `readChecked(zapytanie)`: błąd bazy = wyjątek. Domyślny wybór: licząc kwoty, sprawdzając uprawnienia, przed wysyłką.
 * - `readLogged(zapytanie)`: błąd trafia do dziennika, a `data` jest null. Tylko dla kroków pobocznych PO czymś, czego nie
 *   da się cofnąć (faktura już wystawiona, wyciąg zapisany): wyjątek zgubiłby wynik tej operacji.
 *
 * `.single()` bez wiersza (PGRST116) to nie awaria: `data` jest null.
 */
type DbError = { message: string; code?: string }

const isNoRow = (e: DbError) => e.code === 'PGRST116'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function readChecked<Q extends PromiseLike<any>>(query: Q): Promise<{ data: Awaited<Q>['data'] }> {
  const { data, error } = (await query) as { data: Awaited<Q>['data']; error?: DbError | null }
  if (error && !isNoRow(error)) throw Object.assign(new Error(error.message), { code: error.code })
  return { data }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function readLogged<Q extends PromiseLike<any>>(query: Q): Promise<{ data: Awaited<Q>['data'] }> {
  const { data, error } = (await query) as { data: Awaited<Q>['data']; error?: DbError | null }
  if (error && !isNoRow(error)) console.error('[baza] odczyt pominięty:', error.message)
  return { data }
}

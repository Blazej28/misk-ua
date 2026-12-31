/**
 * Wszystkie wiersze zapytania PostgREST stronami.
 *
 * Supabase oddaje najwyżej 1000 wierszy na zapytanie (max-rows) – `.limit(20000)` niczego nie zmienia, a wynik jest
 * po cichu ucięty. Ten pomocnik pobiera kolejne strony przez `.range(from, to)`, aż strona będzie niepełna.
 *
 * `build(from, to)` musi zwrócić zapytanie z `.range(from, to)` i stabilną kolejnością (`.order` po kolumnie
 * unikalnej, np. `id`, albo po kilku kolumnach zakończonych `id`), inaczej strony mogą się nakładać.
 *
 * Przy przekroczeniu `max` rzuca błąd zamiast oddać niepełne dane (ciche ucięcie było właśnie problemem).
 */
export const PAGE_SIZE = 1000

export async function fetchAll<R = Record<string, unknown>>(
  build: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: R[] | null; error: { message: string; code?: string } | null }>,
  opts: { max?: number; pageSize?: number } = {},
): Promise<R[]> {
  const size = opts.pageSize ?? PAGE_SIZE
  const max = opts.max ?? 200_000
  const out: R[] = []
  for (let from = 0; ; from += size) {
    const { data, error } = await build(from, from + size - 1)
    // kod błędu zostaje (np. isMissingTable(e) działa na złapanym błędzie)
    if (error) throw Object.assign(new Error(error.message), { code: error.code })
    const rows = data ?? []
    out.push(...rows)
    if (rows.length < size) return out
    if (out.length >= max) throw new Error(`Zbyt wiele wierszy (ponad ${max}) – zawęź zakres`)
  }
}

/** Zapytanie PostgREST, które można stronicować (budowniczy Supabase przed `await`). */
interface Pageable<R> extends PromiseLike<{ data: R[] | null; error: PageError | null }> {
  order(column: string, options?: { ascending?: boolean }): Pageable<R>
  range(from: number, to: number): Pageable<R>
}
type PageError = { message: string; code?: string }

/**
 * Wszystkie wiersze gotowego zapytania – zamiennik `.limit(5000)`: `const { data, error } = await allRows(zapytanie)`.
 *
 * Kolejność z zapytania zostaje, a na końcu dochodzi klucz główny (`key`, domyślnie `id`), żeby strony się nie
 * nakładały. Tabela bez kolumny `id` musi podać swój klucz. Wynik ma kształt odpowiedzi Supabase: błąd którejkolwiek
 * strony albo przekroczenie `max` daje `error` i `data: null`, nigdy niepełną listę.
 */
export async function allRows<R>(
  query: PromiseLike<{ data: R[] | null; error: PageError | null }>,
  opts: { key?: string | string[]; max?: number } = {},
): Promise<{ data: R[]; error: null } | { data: null; error: PageError }> {
  let ordered = query as Pageable<R>
  for (const k of [opts.key ?? 'id'].flat()) ordered = ordered.order(k, { ascending: true })
  try {
    return { data: await fetchAll<R>((from, to) => ordered.range(from, to), { max: opts.max }), error: null }
  } catch (e) {
    const error = e as PageError
    // Część miejsc czyta samo `data`: bez wpisu w dzienniku pusta lista nie miałaby wyjaśnienia
    console.error('[allRows]', error.message)
    return { data: null, error }
  }
}

/**
 * Najwyżej `limit` pierwszych wierszy (także ponad 1000) i informacja, czy w bazie są dalsze – dla list, które celowo
 * pokazują część i mają przycisk „Wczytaj starsze”.
 */
export async function firstRows<R>(
  query: PromiseLike<{ data: R[] | null; error: PageError | null }>,
  limit: number,
  key: string | string[] = 'id',
): Promise<{ data: R[]; more: boolean; error: null } | { data: null; more: false; error: PageError }> {
  let ordered = query as Pageable<R>
  for (const k of [key].flat()) ordered = ordered.order(k, { ascending: true })
  const out: R[] = []
  // Jeden wiersz ponad limit mówi, czy jest coś dalej
  while (out.length <= limit) {
    const from = out.length
    const to = Math.min(from + PAGE_SIZE - 1, limit)
    const { data, error } = await ordered.range(from, to)
    if (error) return { data: null, more: false, error }
    out.push(...(data ?? []))
    if ((data ?? []).length < to - from + 1) break
  }
  return { data: out.slice(0, limit), more: out.length > limit, error: null }
}

/** `?limit=` listy: liczba w granicach albo wartość domyślna. */
export function listLimit(raw: string | null, fallback: number, max = 20_000): number {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? Math.min(Math.max(n, fallback), max) : fallback
}

/** Dzieli listę identyfikatorów na porcje do filtra `.in()` (długi adres GET PostgREST zwraca błąd). */
export function chunks<T>(list: readonly T[], size = 200): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/**
 * Wszystkie wiersze dla listy identyfikatorów (`.in(kolumna, ids)`): lista idzie porcjami, bo zbyt długi adres GET
 * kończy się błędem, a każda porcja stronami. Kolejność z zapytania obowiązuje tylko w obrębie porcji – przy liście
 * dłuższej niż `size` posortuj wynik w kodzie. Błąd którejkolwiek porcji daje `data: null`, nigdy niepełną listę.
 */
export async function rowsIn<I, R>(
  ids: readonly I[],
  query: (part: I[]) => PromiseLike<{ data: R[] | null; error: PageError | null }>,
  opts: { key?: string | string[]; max?: number; size?: number } = {},
): Promise<{ data: R[]; error: null } | { data: null; error: PageError }> {
  const { size = 200, ...rest } = opts
  const out: R[] = []
  for (const part of chunks([...new Set(ids)], size)) {
    const { data, error } = await allRows(query(part), rest)
    if (error) return { data: null, error }
    out.push(...data)
  }
  return { data: out, error: null }
}

/**
 * Różne wartości jednej kolumny (np. company_id) bez pobierania wszystkich wierszy tabeli.
 *
 * Crony potrzebują listy firm z tabel, które mają wiersz na każdą fakturę albo zamówienie (setki tysięcy wierszy):
 * fetchAll pobierałby całą tabelę przy każdym przebiegu, a powyżej limitu `max` rzucał błąd – cron po cichu nie robił
 * nic. Tu zapytanie „następna wartość większa od ostatniej” (`.gt(kolumna, after).order(kolumna).limit(1)`)
 * korzysta z indeksu na kolumnie: jedno krótkie zapytanie na każdą wartość + 1.
 *
 * `build(after)` musi zwrócić zapytanie z `.order(column)` i `.limit(n)`, a gdy `after` nie jest null – z
 * `.gt(column, after)`. Przy wielu wartościach (lista firm w cronie) daj `.limit(PAGE_SIZE)`: jedno zapytanie oddaje
 * wtedy wszystkie wartości ze strony. Z `.limit(1)` 20 tys. firm to 20 tys. zapytań po kolei, więcej niż czas crona.
 */
export async function distinctValues(
  build: (
    after: string | null,
  ) => PromiseLike<{ data: Record<string, unknown>[] | null; error: { message: string; code?: string } | null }>,
  column: string,
  opts: { max?: number } = {},
): Promise<string[]> {
  const max = opts.max ?? 100_000
  const out: string[] = []
  let after: string | null = null
  for (;;) {
    const { data, error } = await build(after)
    if (error) throw Object.assign(new Error(error.message), { code: error.code })
    const rows = data ?? []
    const first = rows[0]?.[column]
    if (first === null || first === undefined) return out
    // Zapytanie bez .gt(after) wróciłoby w kółko do tej samej wartości – przerywamy zamiast pętli bez końca
    if (after !== null && String(first) === after)
      throw new Error(`distinctValues: zapytanie musi mieć .gt('${column}', after)`)
    for (const row of rows) {
      const v = row[column]
      if (v === null || v === undefined) return out // puste wartości baza oddaje na końcu
      const s = String(v)
      if (s === after) continue
      out.push(s)
      after = s
      if (out.length >= max) throw new Error(`Zbyt wiele różnych wartości (ponad ${max}) – zawęź zakres`)
    }
  }
}

/**
 * Wszystkie wiersze zapytania stronami „po kluczu” (keyset): każda strona to `klucz > ostatni z poprzedniej`,
 * posortowane po kluczu, `.limit(pageSize)`.
 *
 * fetchAll stronicuje przez OFFSET: baza i tak przechodzi wszystkie pominięte wiersze (z osadzonymi tabelami, np.
 * liniami dekretu), więc czas rośnie z kwadratem liczby wierszy – przy 140 tys. dowodów roku obroty i salda trwały
 * ponad 100 s. Tu każda strona to krótki odczyt z indeksu, czas rośnie liniowo.
 *
 * `build(after, size)` musi zwrócić zapytanie z `.order(key)` i `.limit(size)`, a gdy `after` nie jest null –
 * z `.gt(key, after)`. Klucz musi być unikalny (np. `id`). Wynik jest w kolejności klucza – inną kolejność ustaw
 * sortowaniem w kodzie.
 */
export async function fetchAllByKey<R extends Record<string, unknown>>(
  build: (
    after: string | null,
    size: number,
  ) => PromiseLike<{ data: R[] | null; error: { message: string; code?: string } | null }>,
  key: keyof R & string,
  opts: { max?: number; pageSize?: number } = {},
): Promise<R[]> {
  const size = opts.pageSize ?? PAGE_SIZE
  const max = opts.max ?? 200_000
  const out: R[] = []
  let after: string | null = null
  for (;;) {
    const { data, error } = await build(after, size)
    if (error) throw Object.assign(new Error(error.message), { code: error.code })
    const rows = data ?? []
    out.push(...rows)
    if (rows.length < size) return out
    if (out.length >= max) throw new Error(`Zbyt wiele wierszy (ponad ${max}) – zawęź zakres`)
    const last = String(rows[rows.length - 1][key])
    // Zapytanie bez .gt(key, after) zwracałoby w kółko tę samą stronę – przerywamy zamiast pętli bez końca
    if (last === after) throw new Error(`fetchAllByKey: zapytanie musi mieć .gt('${key}', after)`)
    after = last
  }
}

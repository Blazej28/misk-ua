/**
 * Pełne wyniki zapytań ponad limit wierszy bazy.
 *
 * Supabase (PostgREST „Max rows”) oddaje najwyżej 1000 wierszy na zapytanie i nic o tym nie mówi: `limit` = 20000
 * albo brak `.limit()` dawały po cichu ucięty wynik, więc sumy ksiąg i podatków dużej firmy były za małe.
 * Ta warstwa jest w fetch klienta serwerowego (lib/supabase/server.ts), dlatego działa we wszystkich zapytaniach,
 * także nowych: gdy pierwsza strona jest pełna, a kod prosił o więcej (albo nie podał limitu), dociąga kolejne.
 *
 * Kolejność stron jest stała: do sortowania z zapytania dokładamy `id` (gdy tabela je ma), żeby wiersze z tą samą
 * datą nie powtórzyły się ani nie zniknęły na granicy stron. Zapytania z `.limit()` do 1000, `.single()`, zapisy
 * i funkcje RPC przechodzą bez zmian.
 *
 * Druga granica to długość adresu: `.in('invoice_id', ids)` z setkami identyfikatorów baza odrzuca (414), a kod
 * widział wtedy „brak danych”. Taki filtr dzielimy na porcje i składamy wynik.
 */
export const DB_MAX_ROWS = 1000
/** Więcej wierszy w jednym zapytaniu to błąd w kodzie: wtedy zwracamy błąd zamiast niepełnych danych. */
export const PAGED_MAX_ROWS = 200_000

/** Powyżej tej długości adresu filtr `.in(…)` idzie w porcjach (bramka Supabase odrzuca adresy od ok. 16 kB). */
const MAX_URL = 7000
const IN_CHUNK = 100

const REST_TABLE = /\/rest\/v1\/([^/?]+)$/

/** Liczba wierszy z nagłówka Content-Range („0-999/*”); null, gdy go nie ma. */
function rowsIn(res: Response): number | null {
  const m = /^(\d+)-(\d+)\//.exec(res.headers.get('content-range') ?? '')
  return m ? Number(m[2]) - Number(m[1]) + 1 : null
}

function withStableOrder(url: URL): URL {
  const out = new URL(url)
  const order = out.searchParams.get('order')
  const cols = (order ?? '').split(',').map(c => c.split('.')[0])
  if (!cols.includes('id')) out.searchParams.set('order', order ? `${order},id.asc` : 'id.asc')
  return out
}

function tooMany(): Response {
  const message = `Zbyt wiele wierszy (ponad ${PAGED_MAX_ROWS}) – zawęź zakres`
  return Response.json({ message, code: 'MISK_TOO_MANY_ROWS', details: null, hint: null }, { status: 416 })
}

export async function pagedFetch(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  next: typeof fetch = fetch,
): Promise<Response> {
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  if (method !== 'GET' || input instanceof Request) return next(input, init)
  const url = new URL(String(input))
  const headers = new Headers(init?.headers)
  if (
    !REST_TABLE.test(url.pathname) ||
    headers.has('range') ||
    /vnd\.pgrst\.object|text\/csv/.test(headers.get('accept') ?? '')
  )
    return next(input, init)
  const parts = splitLongIn(url)
  if (parts) return fetchParts(url, parts, init, next)
  return fetchPages(url, init, next)
}

/** Wszystkie strony jednego zapytania (patrz opis na górze pliku). */
async function fetchPages(url: URL, init: RequestInit | undefined, next: typeof fetch): Promise<Response> {
  const limit = url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : Infinity
  if (!(limit > DB_MAX_ROWS)) return next(url.toString(), init)

  const first = await next(url.toString(), init)
  const got = first.ok ? rowsIn(first) : null
  if (got === null || got < DB_MAX_ROWS || got >= limit) return first

  // Pełna strona: pobieramy wszystko od początku w stałej kolejności
  const start = Number(url.searchParams.get('offset') ?? 0)
  const page = (base: URL, offset: number) => {
    const u = new URL(base)
    u.searchParams.set('offset', String(start + offset))
    if (limit !== Infinity) u.searchParams.set('limit', String(limit - offset))
    return next(u.toString(), init)
  }
  let base = withStableOrder(url)
  let res = await page(base, 0)
  if (res.status === 400) {
    // Tabela bez kolumny `id`: zostaje kolejność z zapytania
    base = url
    res = await page(base, 0)
  }
  const rows: unknown[] = []
  const headersOut = new Headers(first.headers)
  for (;;) {
    if (!res.ok) return res
    const part = (await res.json()) as unknown[]
    rows.push(...part)
    if (part.length < DB_MAX_ROWS || rows.length >= limit) break
    if (rows.length >= PAGED_MAX_ROWS) {
      console.error('[baza] zapytanie ponad limit wierszy:', url.pathname)
      return tooMany()
    }
    res = await page(base, rows.length)
    // Dokładnie pełna ostatnia strona: baza odpowiada 416 „poza zakresem” przy liczeniu wierszy
    if (res.status === 416) break
  }
  const total = (first.headers.get('content-range') ?? '').split('/')[1] ?? '*'
  headersOut.set('content-range', `${start}-${start + rows.length - 1}/${total}`)
  headersOut.delete('content-length')
  headersOut.delete('content-encoding')
  return new Response(JSON.stringify(rows), {
    status: total === '*' || Number(total) <= rows.length ? 200 : 206,
    headers: headersOut,
  })
}

/** Wartości filtra `in.(a,"b,c")` – z zachowaniem cudzysłowów. */
function inValues(v: string): string[] {
  return v.slice(4, -1).match(/"(?:[^"\\]|\\.)*"|[^,]+/g) ?? []
}

/** Długi adres z jednym dużym filtrem `.in(…)` → kilka krótszych; null, gdy nie trzeba albo nie można dzielić. */
function splitLongIn(url: URL): URL[] | null {
  if (url.toString().length <= MAX_URL || url.searchParams.has('limit') || url.searchParams.has('offset')) return null
  const big = [...url.searchParams].filter(([, v]) => /^in\.\([\s\S]*\)$/.test(v) && inValues(v).length > IN_CHUNK)
  if (big.length !== 1 || url.searchParams.getAll(big[0][0]).length !== 1) return null
  const [column, filter] = big[0]
  const values = [...new Set(inValues(filter))]
  const out: URL[] = []
  for (let i = 0; i < values.length; i += IN_CHUNK) {
    const u = new URL(url)
    u.searchParams.set(column, `in.(${values.slice(i, i + IN_CHUNK).join(',')})`)
    out.push(u)
  }
  return out
}

async function fetchParts(
  url: URL,
  parts: URL[],
  init: RequestInit | undefined,
  next: typeof fetch,
): Promise<Response> {
  const rows: Record<string, unknown>[] = []
  let last: Response | null = null
  for (const part of parts) {
    const res = await fetchPages(part, init, next)
    if (!res.ok) return res
    rows.push(...((await res.json()) as Record<string, unknown>[]))
    if (rows.length > PAGED_MAX_ROWS) return tooMany()
    last = res
  }
  sortRows(rows, url.searchParams.get('order'))
  const headers = new Headers(last!.headers)
  const counted = !(last!.headers.get('content-range') ?? '*').endsWith('*')
  headers.set('content-range', `${rows.length ? `0-${rows.length - 1}` : '*'}/${counted ? rows.length : '*'}`)
  headers.delete('content-length')
  headers.delete('content-encoding')
  return new Response(JSON.stringify(rows), { status: 200, headers })
}

/** Kolejność z zapytania po złożeniu porcji (zwykłe kolumny: liczby, daty i teksty). */
function sortRows(rows: Record<string, unknown>[], order: string | null) {
  if (!order) return
  const keys = order.split(',').map(o => {
    const [col, ...mods] = o.split('.')
    const desc = mods.includes('desc')
    return { col, desc, nullsFirst: mods.includes('nullsfirst') || (desc && !mods.includes('nullslast')) }
  })
  rows.sort((a, b) => {
    for (const k of keys) {
      const x = a[k.col] ?? null
      const y = b[k.col] ?? null
      if (x === y) continue
      if (x === null || y === null) return (x === null) === k.nullsFirst ? -1 : 1
      const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x) < String(y) ? -1 : 1
      if (d) return k.desc ? -d : d
    }
    return 0
  })
}

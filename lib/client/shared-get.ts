/**
 * Panel klienta: ten sam adres potrzebny kilku kartom naraz pobieramy raz (audyt 360, PERF-23).
 * Wspólne jest zapytanie w toku i jego udany wynik przez `KEEP_MS` od nadejścia, czyli tylko na czas wczytania ekranu.
 * Błąd nie zostaje w pamięci, a `fresh` (po zapisie, „Odśwież”) zawsze pyta od nowa.
 */
const KEEP_MS = 2000
export interface SharedResult {
  ok: boolean
  status: number
  json: Record<string, unknown> | null
}
const running = new Map<string, Promise<SharedResult>>()

export function sharedGet(url: string, opts: { fresh?: boolean } = {}): Promise<SharedResult> {
  const known = running.get(url)
  if (known && !opts.fresh) return known
  const drop = () => running.get(url) === p && running.delete(url)
  const p: Promise<SharedResult> = fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(60_000),
  }).then(async r => ({
    ok: r.ok,
    status: r.status,
    json: r.ok ? ((await r.json()) as Record<string, unknown> | null) : null,
  }))
  running.set(url, p)
  p.then(
    r => (r.ok ? void setTimeout(drop, KEEP_MS) : void drop()),
    () => void drop(),
  )
  return p
}

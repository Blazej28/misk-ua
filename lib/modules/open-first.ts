import { allRows } from '@/lib/supabase/fetch-all'

/** Lista z `?otwarte=1`: sprawy otwarte i najnowsza w ogóle (po niej ekran wie, że historia istnieje). */
interface Query<Q> {
  in(column: string, values: readonly string[]): Q
  limit(n: number): PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>
}
type Result = { data: { id: string }[]; error: null } | { data: null; error: { message: string } }

export async function openFirst<Q extends Query<Q>>(
  /** Zapytanie z kolejnością od najnowszych; tworzone dwa razy, bo zapytanie Supabase jest jednorazowe. */
  query: () => Q,
  open: readonly string[],
): Promise<Result> {
  type Pageable = Parameters<typeof allRows<{ id: string }>>[0]
  const [rows, newest] = await Promise.all([
    allRows(query().in('status', open) as unknown as Pageable),
    query().limit(1),
  ])
  if (rows.error) return { data: null, error: rows.error }
  if (newest.error) return { data: null, error: newest.error }
  const first = newest.data?.[0] as { id: string } | undefined
  return {
    data: first && !rows.data.some(r => r.id === first.id) ? [first, ...rows.data] : rows.data,
    error: null,
  }
}

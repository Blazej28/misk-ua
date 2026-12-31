// Prosta baza w pamięci udająca klienta Supabase (tylko to, czego używają testowane trasy).
export type Row = Record<string, unknown>
export const store: Record<string, Row[]> = {}
export const log: { table: string; op: string; args: unknown[] }[] = []
/** autoId: insert nadaje brakujące `id` (jak baza) – włączane w testach, które czytają id nowego wiersza. */
export const fakeOpts = { autoId: false }
let nextId = 1

/** Kolumna albo pole JSON w zapisie PostgREST (`details->>source`). */
function val(r: Row, col: string): unknown {
  const m = col.match(/^(\w+)->>(\w+)$/)
  return m ? ((r[m[1]] as Row | null)?.[m[2]] ?? null) : r[col]
}

function match(r: Row, filters: ((r: Row) => boolean)[]) {
  return filters.every(f => f(r))
}

export function fakeClient() {
  return {
    rpc: async () => ({ data: null, error: null }),
    storage: { from: () => ({ download: async () => ({ data: null, error: null }), remove: async () => ({}) }) },
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = []
      let op = 'select'
      let payload: Row | Row[] | null = null
      let single: 'one' | 'maybe' | null = null
      let lim = Infinity
      const q: Record<string, unknown> = {}
      const chain =
        (name: string, fn?: (...a: unknown[]) => void) =>
        (...a: unknown[]) => {
          log.push({ table, op: name, args: a })
          fn?.(...a)
          return q
        }
      q.select = chain('select', () => undefined)
      q.eq = chain('eq', (c, v) => {
        const col = String(c)
        if (!col.includes('.')) filters.push(r => String(val(r, col)) === String(v))
      })
      q.match = chain('match', o => {
        for (const [c, v] of Object.entries(o as Record<string, unknown>))
          (q.eq as (c: string, v: unknown) => unknown)(c, v)
      })
      q.neq = chain('neq', (c, v) => filters.push(r => String(val(r, String(c))) !== String(v)))
      q.in = chain('in', (c, v) => {
        const col = String(c)
        if (!col.includes('.')) filters.push(r => (v as unknown[]).map(String).includes(String(r[col])))
      })
      q.is = chain('is', (c, v) => {
        const col = String(c)
        if (!col.includes('.')) filters.push(r => (r[col] ?? null) === v)
      })
      q.like = chain('like', (c, v) => {
        const prefix = String(v).replace(/%$/, '')
        filters.push(r => String(val(r, String(c)) ?? '').startsWith(prefix))
      })
      for (const n of ['order', 'gte', 'lte', 'lt', 'gt', 'or', 'ilike', 'not', 'range', 'filter', 'contains'])
        q[n] = chain(n)
      q.limit = chain('limit', n => {
        lim = Number(n)
      })
      q.maybeSingle = chain('maybeSingle', () => {
        single = 'maybe'
      })
      q.single = chain('single', () => {
        single = 'one'
      })
      q.insert = chain('insert', p => {
        op = 'insert'
        payload = p as Row
      })
      let conflict: string[] = []
      q.upsert = chain('upsert', (p, o) => {
        op = 'upsert'
        payload = p as Row
        // Tylko klucz z biurem (kilka wierszy na firmę); starsze testy liczą na dopisywanie wierszy
        const c = String((o as { onConflict?: string } | undefined)?.onConflict ?? '').split(',')
        if (c.includes('office_key')) conflict = c
      })
      q.update = chain('update', p => {
        op = 'update'
        payload = p as Row
      })
      q.delete = chain('delete', () => {
        op = 'delete'
      })
      q.then = (res: (v: unknown) => void, rej?: (e: unknown) => void) => {
        try {
          const t = (store[table] ??= [])
          let data: unknown
          if (op === 'insert' || op === 'upsert') {
            const given = Array.isArray(payload) ? payload : [payload as Row]
            const rows = fakeOpts.autoId ? given.map(r => ({ id: `id-${nextId++}`, ...r })) : given
            for (const r of rows) {
              const old = conflict.length
                ? t.find(x => conflict.every(c => String(x[c]) === String((r as Row)[c])))
                : undefined
              if (old) Object.assign(old, r, { id: old.id })
              else t.push({ ...r })
            }
            data = rows
          } else if (op === 'update') {
            const hit = t.filter(r => match(r, filters))
            hit.forEach(r => Object.assign(r, payload))
            data = hit
          } else if (op === 'delete') {
            const keep = t.filter(r => !match(r, filters))
            data = t.filter(r => match(r, filters))
            store[table] = keep
          } else {
            // kopie, jak z prawdziwej bazy: późniejszy zapis nie zmienia wcześniej odczytanego wiersza
            data = t
              .filter(r => match(r, filters))
              .slice(0, lim)
              .map(r => ({ ...r }))
          }
          if (single) {
            const arr = data as Row[]
            data = arr[0] ?? null
          }
          res({ data, error: null, count: Array.isArray(data) ? data.length : data ? 1 : 0 })
        } catch (e) {
          rej?.(e)
        }
      }
      return q
    },
  }
}

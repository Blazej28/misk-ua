/**
 * Atrapa klienta Supabase z limitem max-rows jak na produkcji: każde zapytanie oddaje najwyżej 1000 wierszy,
 * niezależnie od `.limit()`. Bez `.order()` wiersze wracają w kolejności wstawienia (jak odczyt z tabeli).
 * Do testów skutków ucięcia list przy dużych firmach (/003). Kolumny w select są ignorowane.
 */
type Row = Record<string, unknown>
export const MAX_ROWS = 1000

export class MaxRowsDb {
  tables: Record<string, Row[]> = {}
  queries: { table: string; rows: number }[] = []
  rows(t: string) {
    return (this.tables[t] ??= [])
  }
  from(table: string) {
    return new MaxRowsQuery(this, table)
  }
  rpc() {
    return Promise.resolve({ data: null, error: null })
  }
}

const str = (v: unknown) => (v === null || v === undefined ? null : String(v))

class MaxRowsQuery implements PromiseLike<{ data: unknown; error: null; count: number | null }> {
  private f: ((r: Row) => boolean)[] = []
  private ord: { col: string; asc: boolean }[] = []
  private lim: number | null = null
  private off = 0
  private head = false
  constructor(
    private db: MaxRowsDb,
    private table: string,
  ) {}
  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    this.head = !!opts?.head
    return this
  }
  eq(c: string, v: unknown) {
    this.f.push(r => str(r[c]) === str(v))
    return this
  }
  neq(c: string, v: unknown) {
    this.f.push(r => str(r[c]) !== str(v))
    return this
  }
  gt(c: string, v: unknown) {
    this.f.push(
      r => r[c] != null && (typeof r[c] === 'number' ? (r[c] as number) > Number(v) : String(r[c]) > String(v)),
    )
    return this
  }
  gte(c: string, v: unknown) {
    this.f.push(r => r[c] != null && String(r[c]) >= String(v))
    return this
  }
  lte(c: string, v: unknown) {
    this.f.push(r => r[c] != null && String(r[c]) <= String(v))
    return this
  }
  in(c: string, vs: unknown[]) {
    const set = new Set(vs.map(str))
    this.f.push(r => set.has(str(r[c])))
    return this
  }
  is(c: string, v: null) {
    this.f.push(r => (r[c] ?? null) === v)
    return this
  }
  not(c: string, op: string, v: unknown) {
    if (op === 'is') this.f.push(r => (r[c] ?? null) !== v)
    else if (op === 'in') {
      const set = new Set(String(v).slice(1, -1).split(','))
      this.f.push(r => !set.has(String(r[c])))
    } else throw new Error(`MaxRowsDb: not.${op} nieobsługiwane`)
    return this
  }
  /** Tylko proste warunki `kolumna.is.null` i `kolumna.eq.wartość` */
  or(expr: string) {
    const parts = expr.split(',').map(e => {
      const m = e.match(/^(\w+)\.(is\.null|eq\.(.*))$/)
      if (!m) throw new Error(`MaxRowsDb: or(${e}) nieobsługiwane`)
      return (r: Row) => (m[2] === 'is.null' ? (r[m[1]] ?? null) === null : str(r[m[1]]) === m[3])
    })
    this.f.push(r => parts.some(fn => fn(r)))
    return this
  }
  lt(c: string, v: unknown) {
    this.f.push(
      r => r[c] != null && (typeof r[c] === 'number' ? (r[c] as number) < Number(v) : String(r[c]) < String(v)),
    )
    return this
  }
  order(col: string, o?: { ascending?: boolean }) {
    this.ord.push({ col, asc: o?.ascending !== false })
    return this
  }
  limit(n: number) {
    this.lim = n
    return this
  }
  range(a: number, b: number) {
    this.off = a
    this.lim = b - a + 1
    return this
  }
  async maybeSingle() {
    const r = this.run()
    const d = r.data as Row[]
    return { data: d[0] ?? null, error: null }
  }
  async single() {
    return this.maybeSingle()
  }
  then<A, B>(
    ok?: ((v: { data: unknown; error: null; count: number | null }) => A | PromiseLike<A>) | null,
    ko?: ((e: unknown) => B | PromiseLike<B>) | null,
  ) {
    return Promise.resolve()
      .then(() => this.run())
      .then(ok, ko)
  }
  private run() {
    let out = this.db.rows(this.table).filter(r => this.f.every(fn => fn(r)))
    const count = out.length
    if (this.ord.length)
      out = [...out].sort((a, b) => {
        for (const o of this.ord) {
          const x = String(a[o.col] ?? '')
          const y = String(b[o.col] ?? '')
          if (x !== y) return (x < y ? -1 : 1) * (o.asc ? 1 : -1)
        }
        return 0
      })
    out = out.slice(this.off, this.off + Math.min(this.lim ?? MAX_ROWS, MAX_ROWS))
    this.db.queries.push({ table: this.table, rows: out.length })
    return { data: this.head ? null : out.map(r => ({ ...r })), error: null, count }
  }
}

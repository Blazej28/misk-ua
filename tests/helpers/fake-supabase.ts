/**
 * Minimalna baza w pamięci z API klienta Supabase (from/select/eq/in/is/not/gte/order/limit/insert/update/delete),
 * do testów przepływów bez prawdziwej bazy. Kolumny w select są ignorowane (zwracamy całe wiersze).
 */
type Row = Record<string, unknown>
type Filter = (r: Row) => boolean

let seq = 0
export const fakeId = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`

export class FakeDb {
  tables: Record<string, Row[]> = {}
  /** Awarie do testów: `tabela.operacja` (np. `personal_receipts.delete`) → komunikat błędu bazy. */
  failures: Record<string, string> = {}
  /** Wywoływane przed wykonaniem operacji – np. zmiana z drugiego urządzenia w trakcie żądania. */
  before: Record<string, () => void> = {}
  /** Domyślne wartości kolumn, jak w bazie. */
  defaults: Record<string, Row> = {
    domain_events: { attempts: 0, done_handlers: [], processed_at: null, locked_until: new Date(0).toISOString() },
  }
  clock = Date.parse('2026-12-08T10:00:00Z')
  now() {
    this.clock += 1000
    return new Date(this.clock).toISOString()
  }
  rows(t: string) {
    return (this.tables[t] ??= [])
  }
  from(table: string) {
    return new Query(this, table)
  }
  /** Magazyn Supabase: usunięte pliki jako `bucket/ścieżka`. */
  removed: string[] = []
  storage = {
    from: (bucket: string) => ({
      remove: async (paths: string[]) => {
        this.removed.push(...paths.map(p => `${bucket}/${p}`))
        return { data: [], error: null }
      },
    }),
  }
  functions: Record<string, (args: Row) => unknown> = {}
  async rpc(fn: string, args: Row) {
    return { data: this.functions[fn]?.(args) ?? null, error: null }
  }
}

type Result = { data: unknown; error: { message: string } | null; count?: number }

class Query implements PromiseLike<Result> {
  private filters: Filter[] = []
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select'
  private payload: Row[] | Row | null = null
  private slice: [number, number] | null = null
  private orderBy: { col: string; asc: boolean } | null = null
  private max: number | null = null
  private head = false
  private returning = false
  constructor(
    private db: FakeDb,
    private table: string,
  ) {}

  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    if (this.op === 'select') this.head = !!opts?.head
    else this.returning = true
    return this
  }
  insert(rows: Row | Row[]) {
    this.op = 'insert'
    this.payload = rows
    return this
  }
  /** Tylko z ignoreDuplicates: wiersz o tym samym kluczu (onConflict) zostaje bez zmian */
  upsert(rows: Row[], o: { onConflict: string; ignoreDuplicates: true }) {
    const key = (r: Row) => JSON.stringify(o.onConflict.split(',').map(c => r[c]))
    const have = new Set(this.db.rows(this.table).map(key))
    return this.insert(rows.filter(r => !have.has(key(r))))
  }
  update(patch: Row) {
    this.op = 'update'
    this.payload = patch
    return this
  }
  delete() {
    this.op = 'delete'
    return this
  }
  eq(c: string, v: unknown) {
    this.filters.push(r => r[c] === v)
    return this
  }
  neq(c: string, v: unknown) {
    this.filters.push(r => r[c] !== v)
    return this
  }
  in(c: string, vs: unknown[]) {
    this.filters.push(r => vs.includes(r[c]))
    return this
  }
  is(c: string, v: null) {
    this.filters.push(r => (r[c] ?? null) === v)
    return this
  }
  not(c: string, _op: 'is', v: null) {
    this.filters.push(r => (r[c] ?? null) !== v)
    return this
  }
  /** jsonb @> [{…}]: tablica obiektów zawiera obiekt z podanymi polami */
  contains(c: string, json: string) {
    const want = (JSON.parse(json) as Row[])[0]
    this.filters.push(r => ((r[c] ?? []) as Row[]).some(x => Object.entries(want).every(([k, v]) => x[k] === v)))
    return this
  }
  like(c: string, pattern: string) {
    this.filters.push(r => String(r[c] ?? '').startsWith(pattern.replace(/%$/, '')))
    return this
  }
  gte(c: string, v: string) {
    this.filters.push(r => String(r[c] ?? '') >= v)
    return this
  }
  lt(c: string, v: number | string) {
    this.filters.push(r => (typeof v === 'number' ? Number(r[c] ?? 0) < v : r[c] != null && String(r[c]) < v))
    return this
  }
  gt(c: string, v: string) {
    this.filters.push(r => String(r[c] ?? '') > v)
    return this
  }
  /** Prosty .or(): „kolumna.eq|is|lt.wartość” po przecinku */
  or(expr: string) {
    const parts = expr.split(',').map(p => p.match(/^(\w+)\.(eq|is|lt)\.(.*)$/)!.slice(1))
    this.filters.push(r =>
      parts.some(([c, op, v]) =>
        op === 'is' ? (r[c] ?? null) === null : op === 'eq' ? r[c] === v : r[c] != null && String(r[c]) < v,
      ),
    )
    return this
  }
  range(from: number, to: number) {
    this.slice = [from, to]
    return this
  }
  order(col: string, o?: { ascending?: boolean }) {
    this.orderBy = { col, asc: o?.ascending !== false }
    return this
  }
  limit(n: number) {
    this.max = n
    return this
  }
  async maybeSingle() {
    const r = await this.run()
    const d = r.data as Row[] | Row | null
    return { data: Array.isArray(d) ? (d[0] ?? null) : d, error: r.error }
  }
  async single() {
    return this.maybeSingle()
  }
  then<A, B>(ok?: ((v: Result) => A | PromiseLike<A>) | null, ko?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(ok, ko)
  }

  private match() {
    return this.db.rows(this.table).filter(r => this.filters.every(f => f(r)))
  }
  private async run(): Promise<Result> {
    const at = `${this.table}.${this.op}`
    this.db.before[at]?.()
    if (this.db.failures[at]) return { data: null, error: { message: this.db.failures[at] } }
    const t = this.db.rows(this.table)
    if (this.op === 'insert') {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[]
      const made = list.map(r => ({ id: fakeId(), created_at: this.db.now(), ...this.db.defaults[this.table], ...r }))
      t.push(...made)
      return { data: made.length === 1 && !Array.isArray(this.payload) ? made[0] : made, error: null }
    }
    if (this.op === 'update') {
      const hit = this.match()
      for (const r of hit) Object.assign(r, this.payload)
      return { data: hit, error: null }
    }
    if (this.op === 'delete') {
      const hit = new Set(this.match())
      this.db.tables[this.table] = t.filter(r => !hit.has(r))
      return { data: [...hit], error: null }
    }
    let out = this.match()
    if (this.orderBy) {
      const { col, asc } = this.orderBy
      out = [...out].sort((a, b) => String(a[col] ?? '').localeCompare(String(b[col] ?? '')) * (asc ? 1 : -1))
    }
    if (this.slice) out = out.slice(this.slice[0], this.slice[1] + 1)
    if (this.max !== null) out = out.slice(0, this.max)
    // kopie wierszy – jak z prawdziwej bazy (zmiana w bazie nie zmienia wcześniej odczytanych danych)
    return this.head
      ? { data: null, error: null, count: out.length }
      : { data: out.map(r => ({ ...r })), error: null, count: out.length }
  }
}

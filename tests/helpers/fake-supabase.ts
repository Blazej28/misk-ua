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
}

class Query implements PromiseLike<{ data: unknown; error: null; count?: number }> {
  private filters: Filter[] = []
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select'
  private payload: Row[] | Row | null = null
  private orderBy: { col: string; asc: boolean } | null = null
  private max: number | null = null
  private head = false
  private returning = false
  constructor(private db: FakeDb, private table: string) {}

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
  gte(c: string, v: string) {
    this.filters.push(r => String(r[c] ?? '') >= v)
    return this
  }
  gt(c: string, v: string) {
    this.filters.push(r => String(r[c] ?? '') > v)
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
    return { data: Array.isArray(d) ? d[0] ?? null : d, error: null }
  }
  async single() {
    return this.maybeSingle()
  }
  then<A, B>(ok?: ((v: { data: unknown; error: null; count?: number }) => A | PromiseLike<A>) | null, ko?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(ok, ko)
  }

  private match() {
    return this.db.rows(this.table).filter(r => this.filters.every(f => f(r)))
  }
  private async run(): Promise<{ data: unknown; error: null; count?: number }> {
    const t = this.db.rows(this.table)
    if (this.op === 'insert') {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[]
      const made = list.map(r => ({ id: fakeId(), created_at: this.db.now(), ...r }))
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
    if (this.max !== null) out = out.slice(0, this.max)
    // kopie wierszy – jak z prawdziwej bazy (zmiana w bazie nie zmienia wcześniej odczytanych danych)
    return this.head ? { data: null, error: null, count: out.length } : { data: out.map(r => ({ ...r })), error: null, count: out.length }
  }
}

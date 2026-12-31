/**
 * Baza w pamięci z API klienta Supabase do testów współbieżności i awarii (test, 16.12.2026).
 * W odróżnieniu od fake-supabase.ts umie:
 * - wstrzyknąć błąd bazy przy wybranym zapytaniu (db.failWhen – „Supabase niedostępny przy N-tym zapytaniu”),
 * - zatrzymać zapytanie do chwili, aż inne się wykona (db.before – kontrolowane przeplecenie dwóch żądań),
 * - unikalne indeksy (db.unique → błąd 23505 jak w Postgresie), upsert z onConflict/ignoreDuplicates, rpc.
 * Kolumny w select są ignorowane (zwracamy całe wiersze), filtry w .or(): „kol.op.wartość” i and(…).
 */
type Row = Record<string, unknown>
type Filter = (r: Row) => boolean
export type Op = 'select' | 'insert' | 'update' | 'delete' | 'upsert' | 'rpc'
export interface OpInfo {
  table: string
  op: Op
  /** numer zapytania w całym teście (od 1) */
  n: number
  payload: unknown
}
export interface DbError {
  message: string
  code?: string
  details?: string
}
type Res = { data: unknown; error: DbError | null; count?: number | null }

let seq = 0
export const chaosId = () => `00000000-0000-4000-9000-${String(++seq).padStart(12, '0')}`

export class ChaosDb {
  tables: Record<string, Row[]> = {}
  /** dziennik zapytań (do asercji) */
  log: OpInfo[] = []
  private n = 0
  private failRules: ((o: OpInfo) => DbError | null | undefined | false)[] = []
  private hooks: ((o: OpInfo) => Promise<void> | void)[] = []
  private uniques: { table: string; cols: string[]; where?: Filter; name: string }[] = []
  private rpcs: Record<string, (args: Record<string, unknown>, db: ChaosDb) => unknown> = {}
  /** jak PostgREST: najwyżej tyle wierszy w jednej odpowiedzi (null = bez ograniczenia) */
  maxRows: number | null = null
  clock = Date.parse('2026-12-16T10:00:00Z')
  now() {
    this.clock += 1000
    return new Date(this.clock).toISOString()
  }
  rows(t: string) {
    return (this.tables[t] ??= [])
  }
  from(table: string) {
    return new ChaosQuery(this, table)
  }
  rpc(name: string, args: Record<string, unknown> = {}) {
    return new ChaosQuery(this, name).asRpc(args)
  }
  /** Błąd bazy, gdy reguła zwróci obiekt błędu (albo true → domyślny błąd połączenia). */
  failWhen(rule: (o: OpInfo) => DbError | boolean | null | undefined) {
    this.failRules.push(o => {
      const r = rule(o)
      return r === true ? { message: 'chaos: connection terminated unexpectedly', code: '08006' } : r || null
    })
    return this
  }
  /** Kod wykonywany przed zapytaniem (np. czekanie na inne żądanie). */
  before(hook: (o: OpInfo) => Promise<void> | void) {
    this.hooks.push(hook)
    return this
  }
  unique(table: string, cols: string[], where?: Filter) {
    this.uniques.push({ table, cols, where, name: `uq_${table}_${cols.join('_')}` })
    return this
  }
  defineRpc(name: string, fn: (args: Record<string, unknown>, db: ChaosDb) => unknown) {
    this.rpcs[name] = fn
    return this
  }
  /** @internal */
  async enter(table: string, op: Op, payload: unknown): Promise<DbError | null> {
    const info: OpInfo = { table, op, n: ++this.n, payload }
    this.log.push(info)
    for (const h of this.hooks) await h(info)
    // przeplecenie: każde zapytanie oddaje sterowanie (jak sieć)
    await Promise.resolve()
    for (const f of this.failRules) {
      const e = f(info)
      if (e) return e
    }
    return null
  }
  /** @internal */
  violates(table: string, candidate: Row, except: Row | null): DbError | null {
    for (const u of this.uniques.filter(x => x.table === table)) {
      if (u.where && !u.where(candidate)) continue
      if (u.cols.some(c => candidate[c] === null || candidate[c] === undefined)) continue
      const clash = this.rows(table).some(
        r => r !== except && (!u.where || u.where(r)) && u.cols.every(c => r[c] === candidate[c]),
      )
      if (clash)
        return {
          code: '23505',
          message: `duplicate key value violates unique constraint "${u.name}"`,
          details: `Key (${u.cols.join(', ')}) already exists.`,
        }
    }
    return null
  }
  /** @internal */
  callRpc(name: string, args: Record<string, unknown>) {
    const fn = this.rpcs[name]
    if (!fn) return { data: null, error: { message: `Could not find the function public.${name}`, code: 'PGRST202' } }
    try {
      return { data: fn(args, this), error: null }
    } catch (e) {
      return { data: null, error: { message: (e as Error).message, code: 'P0001' } }
    }
  }
}

const cmp = (a: unknown, b: unknown) =>
  typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? ''))

const jsonText = (json: unknown, key: string) => {
  const x = (json as Row | null | undefined)?.[key]
  return x === null || x === undefined ? null : String(x)
}

function orFilter(expr: string): Filter {
  // Przecinki tylko na najwyższym poziomie: and(a,b),c → [and(a,b)], [c]
  const parts = (expr.match(/and\([^()]*\)|[^,(]+\([^()]*\)|[^,]+/g) ?? []).map(p => {
    if (p.startsWith('and(')) {
      const all = p.slice(4, -1).split(',').map(orFilter)
      return (r: Row) => all.every(f => f(r))
    }
    const [col, op, ...rest] = p.split('.')
    const v = rest.join('.')
    return (r: Row) => {
      const x = r[col]
      if (op === 'is') return v === 'null' ? (x ?? null) === null : String(x) === v
      if (op === 'not' && v === 'is.null') return (x ?? null) !== null
      if (op === 'eq') return String(x) === v
      if (op === 'in') return v.slice(1, -1).split(',').includes(String(x))
      if (op === 'neq') return String(x) !== v
      if (op === 'lt') return x !== null && x !== undefined && cmp(x, v) < 0
      if (op === 'lte') return x !== null && x !== undefined && cmp(x, v) <= 0
      if (op === 'gt') return x !== null && x !== undefined && cmp(x, v) > 0
      if (op === 'gte') return x !== null && x !== undefined && cmp(x, v) >= 0
      if (op === 'ilike' && /^%[^%]*%$/.test(v))
        return String(x ?? '')
          .toLowerCase()
          .includes(v.slice(1, -1).toLowerCase())
      throw new Error(`chaos-supabase: nieobsługiwany operator .or ${op}`)
    }
  })
  return r => parts.some(f => f(r))
}

class ChaosQuery implements PromiseLike<Res> {
  private filters: Filter[] = []
  private op: Op = 'select'
  private payload: Row[] | Row | null = null
  private orders: { col: string; asc: boolean }[] = []
  private max: number | null = null
  private head = false
  private returning = false
  private onConflict: string[] = []
  private ignoreDuplicates = false
  private rpcArgs: Record<string, unknown> = {}
  constructor(
    private db: ChaosDb,
    private table: string,
  ) {}
  asRpc(args: Record<string, unknown>) {
    this.op = 'rpc'
    this.rpcArgs = args
    return this
  }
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
  upsert(rows: Row | Row[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
    this.op = 'upsert'
    this.payload = rows
    this.onConflict = (opts?.onConflict ?? 'id').split(',').map(s => s.trim())
    this.ignoreDuplicates = !!opts?.ignoreDuplicates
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
  /** Także pole JSON: „metadata->>kind”. */
  eq(c: string, v: unknown) {
    const [col, key] = c.split('->>')
    // ->> daje tekst, więc liczba w JSON równa się swojemu zapisowi
    this.filters.push(r => (key ? jsonText(r[col], key) === String(v) : r[c] === v))
    return this
  }
  neq(c: string, v: unknown) {
    this.filters.push(r => r[c] !== v)
    return this
  }
  /** Tablica w kolumnie zawiera wszystkie podane wartości. */
  contains(c: string, vs: unknown[]) {
    this.filters.push(r => Array.isArray(r[c]) && vs.every(v => (r[c] as unknown[]).includes(v)))
    return this
  }
  in(c: string, vs: unknown[]) {
    this.filters.push(r => vs.includes(r[c]))
    return this
  }
  /** Wzorzec bez % i _ (same znaki, możliwy \\ przed specjalnym) – porównanie bez wielkości liter. */
  ilike(c: string, v: string) {
    if (/^%[^%]*%$/.test(v)) {
      const part = v.slice(1, -1).toLowerCase()
      this.filters.push(r =>
        String(r[c] ?? '')
          .toLowerCase()
          .includes(part),
      )
      return this
    }
    const want = v.replace(/\\(.)/g, '$1').toLowerCase()
    this.filters.push(r => String(r[c] ?? '').toLowerCase() === want)
    return this
  }
  is(c: string, v: null | boolean) {
    const [col, key] = c.split('->>')
    this.filters.push(r => (key ? jsonText(r[col], key) : (r[c] ?? null)) === v)
    return this
  }
  not(c: string, op: string, v: unknown) {
    if (op === 'is') this.filters.push(r => (r[c] ?? null) !== v)
    else if (op === 'in') {
      const list = String(v)
        .replace(/^\(|\)$/g, '')
        .split(',')
      this.filters.push(r => !list.includes(String(r[c])))
    } else if (op === 'eq') this.filters.push(r => r[c] !== v)
    else throw new Error(`chaos-supabase: nieobsługiwany .not ${op}`)
    return this
  }
  gte(c: string, v: unknown) {
    this.filters.push(r => r[c] !== null && r[c] !== undefined && cmp(r[c], v) >= 0)
    return this
  }
  gt(c: string, v: unknown) {
    this.filters.push(r => r[c] !== null && r[c] !== undefined && cmp(r[c], v) > 0)
    return this
  }
  lte(c: string, v: unknown) {
    this.filters.push(r => r[c] !== null && r[c] !== undefined && cmp(r[c], v) <= 0)
    return this
  }
  lt(c: string, v: unknown) {
    this.filters.push(r => r[c] !== null && r[c] !== undefined && cmp(r[c], v) < 0)
    return this
  }
  /** Wzorzec z „%” tylko na końcu. */
  like(c: string, pattern: string) {
    this.filters.push(r => String(r[c] ?? '').startsWith(pattern.replace(/%$/, '')))
    return this
  }
  or(expr: string) {
    this.filters.push(orFilter(expr))
    return this
  }
  order(col: string, o?: { ascending?: boolean }) {
    this.orders.push({ col, asc: o?.ascending !== false })
    return this
  }
  limit(n: number) {
    this.max = n
    return this
  }
  range(from: number, to: number) {
    this.max = to + 1
    this.skip = from
    return this
  }
  private skip = 0
  async maybeSingle(): Promise<Res> {
    const r = await this.run()
    if (r.error) return r
    const d = r.data as Row[] | Row | null
    return { data: Array.isArray(d) ? (d[0] ?? null) : d, error: null }
  }
  async single(): Promise<Res> {
    const r = await this.maybeSingle()
    if (!r.error && r.data === null)
      return { data: null, error: { message: 'JSON object requested, 0 rows', code: 'PGRST116' } }
    return r
  }
  then<A, B>(ok?: ((v: Res) => A | PromiseLike<A>) | null, ko?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(ok, ko)
  }

  private match() {
    return this.db.rows(this.table).filter(r => this.filters.every(f => f(r)))
  }
  private async run(): Promise<Res> {
    const fail = await this.db.enter(this.table, this.op, this.payload ?? this.rpcArgs)
    if (fail) return { data: null, error: fail, count: null }
    if (this.op === 'rpc') return this.db.callRpc(this.table, this.rpcArgs)
    const t = this.db.rows(this.table)
    if (this.op === 'insert' || this.op === 'upsert') {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[]
      const made: Row[] = []
      const staged: Row[] = []
      for (const raw of list) {
        const r: Row = { id: chaosId(), created_at: this.db.now(), ...raw }
        if (this.op === 'upsert') {
          const hit = t.find(x => this.onConflict.every(c => x[c] === r[c]))
          if (hit) {
            if (!this.ignoreDuplicates) {
              Object.assign(hit, raw)
              made.push(hit)
            }
            continue
          }
        }
        const v = this.db.violates(this.table, r, null)
        if (v) {
          // instrukcja w całości wycofana – jak w Postgresie
          this.db.tables[this.table] = t.filter(x => !staged.includes(x))
          return { data: null, error: v }
        }
        staged.push(r)
        t.push(r)
        made.push(r)
      }
      const single = !Array.isArray(this.payload)
      return { data: single && this.op === 'insert' ? made[0] : made, error: null }
    }
    if (this.op === 'update') {
      const hit = this.match()
      for (const r of hit) {
        const next = { ...r, ...(this.payload as Row) }
        const v = this.db.violates(this.table, next, r)
        if (v) return { data: null, error: v }
      }
      for (const r of hit) Object.assign(r, this.payload)
      return { data: hit.map(r => ({ ...r })), error: null }
    }
    if (this.op === 'delete') {
      const hit = new Set(this.match())
      this.db.tables[this.table] = t.filter(r => !hit.has(r))
      return { data: [...hit], error: null }
    }
    let out = this.match()
    if (this.orders.length) {
      out = [...out].sort((a, b) => {
        for (const o of this.orders) {
          const c = cmp(a[o.col], b[o.col]) * (o.asc ? 1 : -1)
          if (c) return c
        }
        return 0
      })
    }
    const count = out.length
    if (this.skip) out = out.slice(this.skip)
    if (this.max !== null) out = out.slice(0, this.max - (this.skip || 0))
    if (this.db.maxRows !== null) out = out.slice(0, this.db.maxRows)
    return this.head ? { data: null, error: null, count } : { data: out.map(r => ({ ...r })), error: null, count }
  }
}

/** Obietnica, którą test zwalnia ręcznie (do przeplatania żądań). */
export function gate() {
  let open!: () => void
  const p = new Promise<void>(r => (open = r))
  return { wait: () => p, open }
}

// Baza „kanarek” do przeglądu izolacji: każda tabela ma wiersz firmy A (AX) i wiersz firmy B (BX) z tekstem CANARY_B.
// Zapytania zachowują się jak PostgREST tylko w zakresie filtrów; filtr nieobsługiwany = przepuszcza (fałszywe alarmy
// sprawdzamy ręcznie). Zapisy dotykające wiersza B są logowane jako „crossWrite”.
export type Row = Record<string, unknown>
type Side = 'A' | 'B'
export const CA = '00000000-0000-4000-8000-0000000000a1'
export const CB = '00000000-0000-4000-8000-0000000000b1'
export const AX = '00000000-0000-4000-8000-0000000000a2'
export const BX = '00000000-0000-4000-8000-0000000000b2'
type VRow = { __v: true; side: Side; table: string }
export const concrete: Record<string, Row[]> = {}
export const inserted: Record<string, Row[]> = {}
export const events: { kind: string; table: string; detail: unknown }[] = []
export const deletedVirtual = new Set<string>()

const NUM =
  /(amount|total|net|gross|price|qty|quantity|count|value|balance|sum|cost|hours|days|minutes|percent|_pln|_eur|rate$|score|size|bytes|tokens|limit|km|weight|units|_no$|position|sort|order_index|attempts)/
export function vval(side: Side, table: string, col: string): unknown {
  const c = col.toLowerCase()
  if (c === 'id') return side === 'A' ? AX : BX
  if (c.includes('company') && (c.endsWith('id') || c === 'company')) return side === 'A' ? CA : CB
  if (c === 'nip' || c.endsWith('_nip')) return side === 'B' ? '5250000002' : '5250000001'
  if (
    /(deleted|archived|revoked|cancelled|canceled|removed|blocked|disabled|ended|expired|closed|locked|left|suspended)_at$/.test(
      c,
    )
  )
    return null
  if (c === 'deleted' || c === 'archived') return false
  if (c.endsWith('_at')) return '2026-01-15T10:00:00.000Z'
  if (c.endsWith('_id') || c.endsWith('_by') || c === 'user') return side === 'A' ? AX : BX
  if (
    c.endsWith('_ids') ||
    c === 'permissions' ||
    c === 'tags' ||
    c === 'items' ||
    c === 'lines' ||
    c === 'attachments' ||
    c.endsWith('_list')
  )
    return []
  if (/^(is_|has_|can_|allow)/.test(c) || c.endsWith('_enabled') || c === 'enabled' || c === 'paid' || c === 'verified')
    return c === 'is_active' ? true : false
  if (c === 'active') return true
  if (c === 'year' || c.endsWith('_year')) return 2026
  if (c === 'month' || c.endsWith('_month')) return 1
  if (c.includes('date') || c.endsWith('_on') || c === 'period' || c === 'day') return '2026-01-15'
  if (c.startsWith('vat_rate') || c === 'vat_rate') return '23'
  if (NUM.test(c)) return 1
  if (c === 'currency') return 'PLN'
  if (c === 'status') return 'draft'
  if (c === 'role') return 'viewer'
  if (c === 'country' || c.endsWith('_country')) return 'PL'
  if (c === 'lang' || c === 'language') return 'pl'
  if (c.includes('email')) return side === 'B' ? 'canary-b@b.test' : 'ok-a@a.test'
  if (c.includes('phone')) return side === 'B' ? '+48500000999' : '+48500000111'
  if (/(data|meta|settings|payload|config|json|extra|details|options|params)$/.test(c))
    return side === 'B' ? { note: 'CANARY_B' } : { note: 'okA' }
  return side === 'B' ? `CANARY_B_${table}_${col}` : `okA_${col}`
}

function get(r: Row | VRow, col: string): unknown {
  if ((r as VRow).__v) {
    const v = r as VRow
    return vval(v.side, v.table, col)
  }
  return (r as Row)[col]
}

// Rozbiór select('a, b:c, rel!inner(x,y), *')
type Sel = { star: boolean; cols: { out: string; src: string }[]; rels: { out: string; rel: string; sel: Sel }[] }
function parseSelect(s: string | undefined): Sel {
  const out: Sel = { star: false, cols: [], rels: [] }
  if (!s || s.trim() === '') return { ...out, star: true }
  const parts: string[] = []
  let depth = 0,
    cur = ''
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      parts.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur.trim()) parts.push(cur)
  for (let p of parts) {
    p = p.trim()
    if (!p) continue
    if (p === '*') {
      out.star = true
      continue
    }
    const paren = p.indexOf('(')
    if (paren > 0) {
      const head = p.slice(0, paren)
      const inner = p.slice(paren + 1, p.lastIndexOf(')'))
      const [alias, relRaw] = head.includes(':') ? head.split(':') : [head, head]
      const rel = relRaw.split('!')[0]
      out.rels.push({ out: alias.split('!')[0].trim(), rel: rel.trim(), sel: parseSelect(inner) })
      continue
    }
    const [a, b] = p.includes(':') ? p.split(':') : [p, p]
    out.cols.push({ out: a.trim(), src: b.split('::')[0].split('->')[0].trim() })
  }
  return out
}

const STAR_COLS = [
  'id',
  'company_id',
  'name',
  'title',
  'description',
  'note',
  'email',
  'phone',
  'number',
  'storage_path',
  'file_path',
  'content',
  'text',
  'created_at',
  'status',
]
function project(r: Row | VRow, sel: Sel, table: string): Row {
  const o: Row = {}
  const isV = (r as VRow).__v
  if (sel.star) {
    if (isV) for (const c of STAR_COLS) o[c] = get(r, c)
    else Object.assign(o, r)
  }
  for (const c of sel.cols) o[c.out] = get(r, c.src)
  for (const rel of sel.rels) {
    // relacja: dane po tej samej stronie (A/B) co wiersz
    const side: Side = isV ? (r as VRow).side : String((r as Row).company_id ?? '') === CB ? 'B' : 'A'
    const sub: VRow = { __v: true, side, table: rel.rel }
    o[rel.out] = project(sub, rel.sel, rel.rel)
  }
  void table
  return o
}

function rowsOf(table: string): (Row | VRow)[] {
  if (concrete[table]) return [...concrete[table], ...(inserted[table] ?? [])]
  const v: (Row | VRow)[] = []
  for (const side of ['A', 'B'] as Side[])
    if (!deletedVirtual.has(`${table}:${side}`)) v.push({ __v: true, side, table })
  return [...v, ...(inserted[table] ?? [])]
}

const str = (x: unknown) =>
  x === null || x === undefined ? null : typeof x === 'object' ? JSON.stringify(x) : String(x)
type F = (r: Row | VRow) => boolean

function parseOr(expr: string): F | null {
  // a.eq.x,b.in.(1,2),and(c.eq.1,d.eq.2)
  const parts: string[] = []
  let depth = 0,
    cur = ''
  for (const ch of expr) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      parts.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur) parts.push(cur)
  const fs: F[] = []
  for (const p of parts) {
    const m = /^([\w.]+)\.(not\.)?(eq|neq|in|is|ilike|like|gte|lte|gt|lt|cs|ov)\.(.*)$/.exec(p.trim())
    if (!m) {
      fs.push(() => true)
      continue
    }
    const [, col, not, op, val] = m
    if (col.includes('.')) {
      fs.push(() => true)
      continue
    }
    let f: F
    if (op === 'eq') f = r => str(get(r, col)) === val
    else if (op === 'neq') f = r => str(get(r, col)) !== val
    else if (op === 'in') {
      const vals = val
        .replace(/^\(|\)$/g, '')
        .split(',')
        .map(x => x.replace(/^"|"$/g, ''))
      f = r => vals.includes(String(get(r, col)))
    } else if (op === 'is') f = r => (val === 'null' ? get(r, col) == null : String(get(r, col)) === val)
    else f = () => true
    fs.push(not ? r => !f(r) : f)
  }
  return r => fs.some(f => f(r))
}

export function canaryClient() {
  const client = {
    auth: { getUser: async () => ({ data: { user: null }, error: null }) },
    rpc(name: string, args?: unknown) {
      events.push({ kind: 'rpc', table: name, detail: args })
      const res = { data: null, error: null }
      const p: Record<string, unknown> = {
        then: (a: (v: unknown) => void) => a(res),
      }
      for (const n of ['select', 'single', 'maybeSingle', 'eq', 'limit', 'order', 'in']) p[n] = () => p
      return p
    },
    storage: {
      from(bucket: string) {
        const ev = (op: string, d: unknown) => events.push({ kind: 'storage', table: bucket, detail: { op, d } })
        return {
          createSignedUrl: async (path: string) => (
            ev('sign', path),
            { data: { signedUrl: `https://storage.test/${bucket}/${path}` }, error: null }
          ),
          createSignedUrls: async (paths: string[]) => (
            ev('signMany', paths),
            { data: paths.map(p => ({ path: p, signedUrl: `https://storage.test/${bucket}/${p}` })), error: null }
          ),
          createSignedUploadUrl: async (path: string) => (
            ev('signUpload', path),
            { data: { path, token: 't', signedUrl: 'https://storage.test/u' }, error: null }
          ),
          download: async (path: string) => (
            ev('download', path),
            { data: new Blob([`FILE:${bucket}/${path}`]), error: null }
          ),
          upload: async (path: string) => (ev('upload', path), { data: { path }, error: null }),
          remove: async (paths: string[]) => (ev('remove', paths), { data: [], error: null }),
          move: async (a: string, b: string) => (ev('move', [a, b]), { data: null, error: null }),
          copy: async (a: string, b: string) => (ev('copy', [a, b]), { data: null, error: null }),
          list: async (prefix: string) => (ev('list', prefix), { data: [], error: null }),
          getPublicUrl: (path: string) => (
            ev('public', path),
            { data: { publicUrl: `https://storage.test/${bucket}/${path}` } }
          ),
        }
      },
    },
    from(table: string) {
      const filters: F[] = []
      let op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select'
      let payload: Row | Row[] | null = null
      let single: 'one' | 'maybe' | null = null
      let lim = Infinity
      let sel: Sel = parseSelect('*')
      let head = false
      let rangeFrom = 0
      const q: Record<string, unknown> = {}
      const ch =
        (fn: (...a: unknown[]) => void) =>
        (...a: unknown[]) => (fn(...a), q)
      q.select = ch((s, o) => {
        sel = parseSelect(s as string)
        if ((o as { head?: boolean })?.head) head = true
      })
      const colOk = (c: unknown) => !String(c).includes('.')
      q.eq = ch((c, v) => colOk(c) && filters.push(r => str(get(r, String(c))) === str(v)))
      q.neq = ch((c, v) => colOk(c) && filters.push(r => str(get(r, String(c))) !== str(v)))
      q.in = ch(
        (c, v) => colOk(c) && filters.push(r => ((v as unknown[]) ?? []).map(str).includes(str(get(r, String(c))))),
      )
      q.is = ch(
        (c, v) => colOk(c) && filters.push(r => (v === null ? get(r, String(c)) == null : get(r, String(c)) === v)),
      )
      q.match = ch(o => {
        for (const [c, v] of Object.entries(o as Row)) filters.push(r => str(get(r, c)) === str(v))
      })
      q.or = ch(e => {
        const f = parseOr(String(e))
        if (f) filters.push(f)
      })
      q.not = ch((c, o2, v) => {
        if (!colOk(c)) return
        if (o2 === 'is' && v === null) filters.push(r => get(r, String(c)) != null)
        if (o2 === 'eq') filters.push(r => str(get(r, String(c))) !== str(v))
      })
      q.filter = ch((c, o2, v) => {
        if (o2 === 'eq' && colOk(c)) filters.push(r => str(get(r, String(c))) === str(v))
      })
      for (const n of [
        'order',
        'gte',
        'lte',
        'lt',
        'gt',
        'ilike',
        'like',
        'contains',
        'containedBy',
        'overlaps',
        'textSearch',
        'abortSignal',
        'returns',
        'csv',
        'throwOnError',
        'neq_any',
      ])
        q[n] = ch(() => undefined)
      q.limit = ch(n => (lim = Number(n)))
      q.range = ch((a, b) => {
        rangeFrom = Number(a)
        lim = Number(b) - Number(a) + 1
      })
      q.maybeSingle = ch(() => (single = 'maybe'))
      q.single = ch(() => (single = 'one'))
      q.insert = ch(p => {
        op = 'insert'
        payload = p as Row
      })
      q.upsert = ch(p => {
        op = 'upsert'
        payload = p as Row
      })
      q.update = ch(p => {
        op = 'update'
        payload = p as Row
      })
      q.delete = ch(() => (op = 'delete'))
      q.then = (res: (v: unknown) => void, rej?: (e: unknown) => void) => {
        try {
          let data: unknown
          if (op === 'insert' || op === 'upsert') {
            const rows = (Array.isArray(payload) ? payload : [payload as Row]).map(r => ({
              id: r?.id ?? `ins-${Math.random().toString(36).slice(2, 8)}`,
              ...r,
            }))
            ;(inserted[table] ??= []).push(...rows)
            events.push({ kind: op, table, detail: rows })
            data = rows.map(r => project(r, sel, table))
          } else if (op === 'update' || op === 'delete') {
            const hit = rowsOf(table).filter(r => filters.every(f => f(r)))
            for (const r of hit) {
              const side = (r as VRow).__v ? (r as VRow).side : String((r as Row).company_id ?? '') === CB ? 'B' : 'A'
              events.push({ kind: op, table, detail: { side, payload } })
              if (op === 'update' && !(r as VRow).__v) Object.assign(r as Row, payload)
              if (op === 'delete' && (r as VRow).__v) deletedVirtual.add(`${table}:${side}`)
            }
            data = hit.map(r => project(r, sel, table))
          } else {
            data = rowsOf(table)
              .filter(r => filters.every(f => f(r)))
              .slice(rangeFrom, rangeFrom + lim)
              .map(r => project(r, sel, table))
          }
          const arr = data as Row[]
          const count = arr.length
          if (head) data = null
          if (single) data = arr[0] ?? null
          if (single === 'one' && !data)
            return res({ data: null, error: { message: 'no rows', code: 'PGRST116' }, count: 0 })
          res({ data, error: null, count, status: 200 })
        } catch (e) {
          rej?.(e)
        }
      }
      return q
    },
    schema() {
      return client
    },
  }
  return client
}

export function resetCanary() {
  for (const k of Object.keys(concrete)) delete concrete[k]
  for (const k of Object.keys(inserted)) delete inserted[k]
  events.length = 0
  deletedVirtual.clear()
}

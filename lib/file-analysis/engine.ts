import { compileFormula, resolveColumn } from './expr'
import type { Cond, DataTable, Plan, ResultSheet, RunResult, Step, Value } from './types'
import { compareValues, isEmpty, key, norm, round2, text, toDate, toNum } from './values'

/** Napisy w wyniku (w języku wersji): statusy porównania, wiersz „Razem”, nazwy kolumn z agregacji. */
export interface EngineLabels {
  total: string
  status: string
  onlyA: string
  onlyB: string
  different: string
  same: string
  diff: string // „Różnica”
  item: string // „Pozycja” (porównanie „w dół”)
  valueA: string // „Plik A”
  valueB: string // „Plik B”
  sum: string // „razem” – kwota bez opisu na wydruku blokowym
  wholeKey: string // „(cała pozycja)” – w porównaniu „w dół”, gdy klucza nie ma w drugim pliku
  agg: Record<'sum' | 'count' | 'avg' | 'min' | 'max' | 'first' | 'last' | 'count_distinct' | 'join', string>
  empty: string // nazwa grupy/arkusza dla pustej wartości
}

export const MAX_RESULT_ROWS = 300_000
const MAX_PIVOT_COLS = 200
const MAX_SHEETS = 200

type Sheet = ResultSheet

const clone = (t: { name: string; columns: string[]; rows: Value[][] }): Sheet => ({
  name: t.name,
  columns: [...t.columns],
  rows: t.rows,
})

function findTable(tables: DataTable[], id: string): DataTable {
  const t = tables.find(x => x.id === id) ?? tables.find(x => norm(x.name) === norm(id))
  if (!t) throw new Error(`Немає таблиці «${id}»`)
  return t
}

function condFn(columns: string[], c: Cond): (row: Value[]) => boolean {
  const i = resolveColumn(columns, c.col)
  const raw = c.value
  // wartość „[Inna kolumna]” = porównanie z inną kolumną tego samego wiersza
  let other = -1
  if (typeof raw === 'string' && /^\[.+\]$/.test(raw)) {
    try {
      other = resolveColumn(columns, raw.slice(1, -1))
    } catch {
      other = -1
    }
  }
  const val = (row: Value[]): Value => (other > -1 ? (row[other] ?? null) : Array.isArray(raw) ? null : (raw ?? null))
  switch (c.op) {
    case 'eq':
      return row => key(row[i]) === key(val(row))
    case 'neq':
      return row => key(row[i]) !== key(val(row))
    case 'contains':
      return row => norm(row[i]).includes(norm(val(row)))
    case 'not_contains':
      return row => !norm(row[i]).includes(norm(val(row)))
    case 'starts_with':
      return row => norm(row[i]).startsWith(norm(val(row)))
    case 'ends_with':
      return row => norm(row[i]).endsWith(norm(val(row)))
    case 'gt':
      return row => !isEmpty(row[i]) && compareValues(row[i], val(row)) > 0
    case 'gte':
      return row => !isEmpty(row[i]) && compareValues(row[i], val(row)) >= 0
    case 'lt':
      return row => !isEmpty(row[i]) && compareValues(row[i], val(row)) < 0
    case 'lte':
      return row => !isEmpty(row[i]) && compareValues(row[i], val(row)) <= 0
    case 'empty':
      return row => isEmpty(row[i])
    case 'not_empty':
      return row => !isEmpty(row[i])
    case 'in': {
      const set = new Set((Array.isArray(raw) ? raw : [raw ?? null]).map(v => key(v)))
      return row => set.has(key(row[i]))
    }
  }
}

function uniqueName(columns: string[], name: string): string {
  if (!columns.includes(name)) return name
  let k = 2
  while (columns.includes(`${name} (${k})`)) k++
  return `${name} (${k})`
}

function keyOf(row: Value[], idx: number[]): string {
  return idx.map(i => key(row[i])).join('\u0001')
}

/** Kolumny liczbowe: co najmniej połowa niepustych wartości to liczby (i nie są to daty w tekście). */
export function numericColumns(sheet: { columns: string[]; rows: Value[][] }): number[] {
  const out: number[] = []
  const sample = sheet.rows.length > 2000 ? sheet.rows.slice(0, 2000) : sheet.rows
  sheet.columns.forEach((_, i) => {
    let filled = 0
    let nums = 0
    for (const r of sample) {
      const v = r[i]
      if (isEmpty(v)) continue
      filled++
      if (typeof v === 'number' || (toNum(v) !== null && !toDate(v as Value, false))) nums++
    }
    if (filled && nums / filled >= 0.5) out.push(i)
  })
  return out
}

function aggregate(fn: keyof EngineLabels['agg'], values: Value[]): Value {
  switch (fn) {
    case 'count':
      return values.length
    case 'count_distinct':
      return new Set(values.filter(v => !isEmpty(v)).map(key)).size
    case 'first':
      return values.find(v => !isEmpty(v)) ?? null
    case 'last':
      return [...values].reverse().find(v => !isEmpty(v)) ?? null
    case 'join':
      return [...new Set(values.filter(v => !isEmpty(v)).map(text))].join(', ').slice(0, 2000)
    default: {
      const nums = values.map(toNum).filter((n): n is number => n !== null)
      if (!nums.length) return fn === 'sum' ? 0 : null
      if (fn === 'sum') return round2(nums.reduce((s, n) => s + n, 0))
      if (fn === 'avg') return round2(nums.reduce((s, n) => s + n, 0) / nums.length)
      if (fn === 'min') return Math.min(...nums)
      return Math.max(...nums)
    }
  }
}

function applyStep(sheets: Sheet[], step: Step, tables: DataTable[], L: EngineLabels, warnings: string[]): Sheet[] {
  const each = (f: (s: Sheet) => Sheet) => sheets.map(f)
  switch (step.op) {
    case 'use':
      return [clone(findTable(tables, step.table))]

    case 'header_row':
      return each(s => {
        const r = step.row - 1
        const head = s.rows[r]
        if (!head) throw new Error(`Немає рядка ${step.row}`)
        const cols: string[] = []
        head.forEach((v, i) => cols.push(uniqueName(cols, text(v).trim() || s.columns[i] || `Kolumna ${i + 1}`)))
        for (let i = head.length; i < s.columns.length; i++) cols.push(uniqueName(cols, s.columns[i]))
        return { ...s, columns: cols, rows: s.rows.slice(r + 1) }
      })

    case 'filter':
      return each(s => {
        const all = (step.all ?? []).map(c => condFn(s.columns, c))
        const any = (step.any ?? []).map(c => condFn(s.columns, c))
        return {
          ...s,
          rows: s.rows.filter(r => all.every(f => f(r)) && (!any.length || any.some(f => f(r)))),
        }
      })

    case 'sort':
      return each(s => {
        const by = step.by.map(b => ({ i: resolveColumn(s.columns, b.col), d: b.desc ? -1 : 1 }))
        const rows = [...s.rows].sort((a, b) => {
          for (const { i, d } of by) {
            const c = compareValues(a[i], b[i])
            if (c) return c * d
          }
          return 0
        })
        return { ...s, rows }
      })

    case 'select':
      return each(s => {
        const idx = step.cols.map(c => resolveColumn(s.columns, c))
        return { ...s, columns: idx.map(i => s.columns[i]), rows: s.rows.map(r => idx.map(i => r[i] ?? null)) }
      })

    case 'rename':
      return each(s => {
        const columns = [...s.columns]
        for (const { from, to } of step.map) columns[resolveColumn(columns, from)] = to
        return { ...s, columns }
      })

    case 'add_column':
      return each(s => {
        const f = compileFormula(step.expr, s.columns)
        const name = uniqueName(s.columns, step.name)
        return { ...s, columns: [...s.columns, name], rows: s.rows.map(r => [...padRow(r, s.columns.length), f(r)]) }
      })

    case 'group':
      return each(s => {
        const by = step.by.map(c => resolveColumn(s.columns, c))
        const aggs = step.aggs.map(a => ({
          fn: a.fn,
          i: a.col ? resolveColumn(s.columns, a.col) : -1,
          name: a.as || (a.col ? `${L.agg[a.fn]}: ${s.columns[resolveColumn(s.columns, a.col)]}` : L.agg[a.fn]),
        }))
        const groups = new Map<string, { head: Value[]; rows: Value[][] }>()
        for (const r of s.rows) {
          const k = keyOf(r, by)
          let g = groups.get(k)
          if (!g) {
            g = { head: by.map(i => r[i] ?? null), rows: [] }
            groups.set(k, g)
          }
          g.rows.push(r)
        }
        const columns: string[] = by.map(i => s.columns[i])
        for (const a of aggs) columns.push(uniqueName(columns, a.name))
        const rows = [...groups.values()].map(g => [
          ...g.head,
          ...aggs.map(a => aggregate(a.fn, a.i < 0 ? g.rows.map(() => 1) : g.rows.map(r => r[a.i] ?? null))),
        ])
        return { ...s, columns, rows }
      })

    case 'pivot':
      return each(s => {
        const rIdx = step.rows.map(c => resolveColumn(s.columns, c))
        const cIdx = resolveColumn(s.columns, step.cols)
        const vIdx = resolveColumn(s.columns, step.value)
        const fn = step.fn ?? 'sum'
        const colKeys = new Map<string, string>()
        for (const r of s.rows) {
          const k = key(r[cIdx])
          if (!colKeys.has(k)) colKeys.set(k, text(r[cIdx]) || L.empty)
          if (colKeys.size > MAX_PIVOT_COLS) throw new Error(`Забагато різних значень у стовпці «${step.cols}»`)
        }
        const order = [...colKeys.entries()].sort((a, b) => compareValues(a[1], b[1]))
        const cells = new Map<string, { head: Value[]; vals: Map<string, Value[]> }>()
        for (const r of s.rows) {
          const rk = keyOf(r, rIdx)
          let e = cells.get(rk)
          if (!e) {
            e = { head: rIdx.map(i => r[i] ?? null), vals: new Map() }
            cells.set(rk, e)
          }
          const ck = key(r[cIdx])
          const list = e.vals.get(ck) ?? []
          list.push(r[vIdx] ?? null)
          e.vals.set(ck, list)
        }
        const columns = [...rIdx.map(i => s.columns[i]), ...order.map(([, label]) => label), L.total]
        const rows = [...cells.values()].map(e => {
          const parts = order.map(([ck]) => (e.vals.has(ck) ? aggregate(fn, e.vals.get(ck)!) : null))
          const all = [...e.vals.values()].flat()
          return [...e.head, ...parts, aggregate(fn, all)]
        })
        return { ...s, columns, rows }
      })

    case 'dedupe':
      return each(s => {
        const idx = step.cols?.length ? step.cols.map(c => resolveColumn(s.columns, c)) : s.columns.map((_, i) => i)
        const seen = new Set<string>()
        const rows = s.rows.filter(r => {
          const k = keyOf(r, idx)
          if (seen.has(k)) return false
          seen.add(k)
          return true
        })
        if (rows.length < s.rows.length) warnings.push(`dedupe:${s.rows.length - rows.length}`)
        return { ...s, rows }
      })

    case 'compare':
      return each(a => {
        const b = findTable(tables, step.with)
        const ka = step.keys.map(k => resolveColumn(a.columns, k.a))
        const kb = step.keys.map(k => resolveColumn(b.columns, k.b))
        const pairs = comparePairs(step, a, b, ka, kb)
        const va = pairs.map(p => p.a)
        const vb = pairs.map(p => p.b)
        const tol = step.tolerance ?? 0.005
        // Kilka wierszy z tym samym kluczem = suma wartości (np. kilka przelewów dla jednej osoby)
        const index = (rows: Value[][], keys: number[], vals: number[]) => {
          const m = new Map<string, { head: Value[]; sums: number[]; n: number }>()
          for (const r of rows) {
            const k = keyOf(r, keys)
            let e = m.get(k)
            if (!e) {
              e = { head: keys.map(i => r[i] ?? null), sums: vals.map(() => 0), n: 0 }
              m.set(k, e)
            }
            vals.forEach((i, j) => (e!.sums[j] += toNum(r[i]) ?? 0))
            e.n++
          }
          return m
        }
        const A = index(a.rows, ka, va)
        const B = index(b.rows, kb, vb)
        const names = pairs.map(p => (p.a >= 0 ? a.columns[p.a] : b.columns[p.b]))
        if (step.long) return compareLong(a, ka, names, A, B, step.show === 'all', step.tolerance ?? 0.005, L)
        const columns = [...ka.map(i => a.columns[i])]
        pairs.forEach((_, j) => {
          const an = names[j]
          const bn = b.columns[vb[j]]
          columns.push(`${an} (A)`, `${bn} (B)`, `${L.diff}: ${an}`)
        })
        columns.push(L.status)
        const rows: Value[][] = []
        const keys = new Set([...A.keys(), ...B.keys()])
        for (const k of keys) {
          const ea = A.get(k)
          const eb = B.get(k)
          const head = (ea ?? eb)!.head
          const vals: Value[] = []
          let differs = false
          pairs.forEach((_, j) => {
            const x = ea ? round2(ea.sums[j]) : null
            const y = eb ? round2(eb.sums[j]) : null
            const d = round2((x ?? 0) - (y ?? 0))
            if (Math.abs(d) > tol) differs = true
            vals.push(x, y, d)
          })
          const status = !ea ? L.onlyB : !eb ? L.onlyA : differs ? L.different : L.same
          if (step.show !== 'all' && status === L.same) continue
          rows.push([...head, ...vals, status])
        }
        return { ...a, columns, rows }
      })

    case 'blocks':
      return each(s => flattenBlocks(s, step, L))

    case 'save': {
      const s = sheets[0]
      if (!s) throw new Error('Немає таблиці для збереження')
      const i = tables.findIndex(t => norm(t.id) === norm(step.as))
      const saved: DataTable = { id: step.as, name: step.as, columns: [...s.columns], rows: s.rows }
      if (i > -1) tables[i] = saved
      else tables.push(saved)
      return sheets
    }

    case 'lookup':
      return each(a => lookupStep(a, step, tables, warnings))

    case 'append':
      return each(a => {
        const columns = [...a.columns]
        const parts = step.tables.map(id => findTable(tables, id))
        for (const t of parts) for (const c of t.columns) if (!columns.some(x => norm(x) === norm(c))) columns.push(c)
        const map = (t: { columns: string[] }) => t.columns.map(c => columns.findIndex(x => norm(x) === norm(c)))
        const place = (r: Value[], m: number[]) => {
          const out: Value[] = columns.map(() => null)
          m.forEach((to, from) => (out[to] = r[from] ?? null))
          return out
        }
        const ma = map(a)
        const rows = a.rows.map(r => place(r, ma))
        for (const t of parts) {
          const mt = map(t)
          for (const r of t.rows) rows.push(place(r, mt))
        }
        return { ...a, columns, rows }
      })

    case 'split': {
      const out: Sheet[] = []
      for (const s of sheets) {
        const i = resolveColumn(s.columns, step.by)
        const parts = new Map<string, Sheet>()
        for (const r of s.rows) {
          const k = key(r[i])
          let p = parts.get(k)
          if (!p) {
            if (parts.size >= MAX_SHEETS)
              throw new Error(`Забагато різних значень у стовпці «${step.by}» (макс. ${MAX_SHEETS} аркушів)`)
            p = {
              name: text(r[i]).trim() || L.empty,
              columns: s.columns,
              rows: [],
            }
            parts.set(k, p)
          }
          p.rows.push(r)
        }
        out.push(...[...parts.values()].sort((x, y) => compareValues(x.name, y.name)))
      }
      return out
    }

    case 'total':
      return each(s => {
        const idx = step.cols?.length ? step.cols.map(c => resolveColumn(s.columns, c)) : numericColumns(s)
        const row: Value[] = s.columns.map(() => null)
        for (const i of idx) row[i] = round2(s.rows.reduce((sum, r) => sum + (toNum(r[i]) ?? 0), 0))
        const labelAt = s.columns.findIndex((_, i) => !idx.includes(i))
        row[labelAt > -1 ? labelAt : 0] = L.total
        return { ...s, rows: [...s.rows, row], totalRow: true }
      })

    case 'limit':
      return each(s => ({ ...s, rows: s.rows.slice(0, step.n) }))

    default:
      // plan z nowszej wersji serwera w starej karcie przeglądarki
      throw new Error(`Невідомий крок «${(step as { op?: string }).op}» – оновіть сторінку (Ctrl+F5)`)
  }
}

type CompareStep = Extract<Step, { op: 'compare' }>

/** Pary kolumn do porównania: wskazane w planie albo (all_values) wszystkie liczbowe o tej samej nazwie. */
function comparePairs(
  step: CompareStep,
  a: { columns: string[]; rows: Value[][] },
  b: { columns: string[]; rows: Value[][] },
  ka: number[],
  kb: number[],
): { a: number; b: number }[] {
  const out = (step.values ?? []).map(v => ({ a: resolveColumn(a.columns, v.a), b: resolveColumn(b.columns, v.b) }))
  if (!step.all_values) return out
  const numA = new Set(numericColumns(a))
  const numB = new Set(numericColumns(b))
  const byName = new Map(b.columns.map((c, i) => [norm(c), i]))
  a.columns.forEach((c, i) => {
    const j = byName.get(norm(c))
    if (j === undefined || ka.includes(i) || kb.includes(j) || out.some(p => p.a === i)) return
    if (numA.has(i) || numB.has(j)) out.push({ a: i, b: j })
  })
  // kolumny tylko w B (np. składnik, którego nie ma w pliku A) – porównujemy z zerem
  b.columns.forEach((c, j) => {
    if (kb.includes(j) || out.some(p => p.b === j) || !numB.has(j)) return
    if (!a.columns.some(x => norm(x) === norm(c))) out.push({ a: -1 - j, b: j })
  })
  return out
}

/** Porównanie „w dół”: klucz + Pozycja + wartość w A, w B, różnica i status. */
function compareLong(
  a: Sheet,
  ka: number[],
  names: string[],
  A: Map<string, { head: Value[]; sums: number[] }>,
  B: Map<string, { head: Value[]; sums: number[] }>,
  all: boolean,
  tol: number,
  L: EngineLabels,
): Sheet {
  const columns = [...ka.map(i => a.columns[i]), L.item, L.valueA, L.valueB, L.diff, L.status]
  const rows: Value[][] = []
  for (const k of new Set([...A.keys(), ...B.keys()])) {
    const ea = A.get(k)
    const eb = B.get(k)
    const head = (ea ?? eb)!.head
    // klucza nie ma w jednym pliku: jeden wiersz zamiast wiersza na każdą pozycję
    if (!ea || !eb) {
      rows.push([...head, L.wholeKey, null, null, null, !ea ? L.onlyB : L.onlyA])
      continue
    }
    names.forEach((name, j) => {
      const x = ea ? round2(ea.sums[j]) : null
      const y = eb ? round2(eb.sums[j]) : null
      if (!x && !y) return // pozycji nie ma w żadnym pliku dla tej osoby
      const d = round2((x ?? 0) - (y ?? 0))
      const status = !ea ? L.onlyB : !eb ? L.onlyA : Math.abs(d) > tol ? L.different : L.same
      if (!all && status === L.same) return
      rows.push([...head, name, x, y, d, status])
    })
  }
  return { ...a, columns, rows }
}

type BlocksStep = Extract<Step, { op: 'blocks' }>

const isLetterName = (c: string) => /^[A-Z]{1,3}$/.test(c)

/**
 * Wydruk blokowy → jeden wiersz na blok. Blok zaczyna wiersz spełniający „start” (kończy go następny start
 * albo „stop”). „carry” – wartość zapamiętana z wiersza nad blokami (np. nazwisko nad kilkoma listami płac),
 * „fields” – wartość z wiersza wewnątrz bloku (np. numer listy). Reszta: w każdym wierszu tekst, a po nim
 * (w prawo) liczba = para opis → kwota; kolumna „Sekcja: opis” (sekcja = nagłówek nad opisem). Kwota bez opisu
 * to suma sekcji: „Sekcja: razem (pierwszy–ostatni opis)”. Powtórzony opis w bloku jest sumowany.
 */
export function flattenBlocks(s: Sheet, step: BlocksStep, L: EngineLabels): Sheet {
  const starts = step.start.map(c => condFn(s.columns, c))
  const stops = (step.stop ?? []).map(c => condFn(s.columns, c))
  const pick = (list: BlocksStep['carry']) =>
    (list ?? []).map(c => {
      const i = resolveColumn(s.columns, c.col)
      const when = c.when ? condFn(s.columns, c.when) : (r: Value[]) => !isEmpty(r[i])
      return { i, as: c.as, when, w: c.when ? resolveColumn(s.columns, c.when.col) : i }
    })
  const carry = pick(step.carry)
  const fields = pick(step.fields)
  // kolumny tożsamości (nazwisko, numer listy, Lp.) nie są kwotami
  const idCols = new Set([...carry, ...fields].flatMap(x => [x.i, x.w]))
  // sekcja kolumny = najbliższy nagłówek z nazwą w lewo (kolumny bez nagłówka mają nazwy A, B, C…)
  const sectionAt: number[] = []
  let last = -1
  s.columns.forEach((c, i) => {
    if (!isLetterName(c)) last = i
    sectionAt.push(last)
  })
  const sectionName = (sec: number) => {
    const h = sec > -1 ? s.columns[sec].trim() : ''
    return h.includes(',') ? '' : h // „Zal. pod., Zdrow., Koszty…” – sam opis („Zal.”, „Zdr.”) jest czytelniejszy
  }
  const label = (v: Value) => text(v).trim().replace(/:$/, '').trim()

  interface Rec {
    head: Value[]
    vals: Map<string, number>
    seen: Map<number, string[]>
  }
  const recs: Rec[] = []
  const order: string[] = []
  const carried: Value[] = carry.map(() => null)
  let cur: Rec | null = null
  const add = (name: string, n: number) => {
    if (!cur) return
    if (!cur.vals.has(name)) {
      cur.vals.set(name, 0)
      if (!order.includes(name)) order.push(name)
    }
    cur.vals.set(name, round2(cur.vals.get(name)! + n))
  }

  for (const r of s.rows) {
    const isStart = starts.some(f => f(r))
    if (!isStart && stops.some(f => f(r))) {
      cur = null
      carry.forEach((c, j) => c.when(r) && (carried[j] = r[c.i] ?? null))
      continue
    }
    carry.forEach((c, j) => c.when(r) && (carried[j] = r[c.i] ?? null))
    if (isStart) {
      cur = { head: [...carried, ...fields.map(() => null)], vals: new Map(), seen: new Map() }
      recs.push(cur)
    }
    if (!cur) continue
    fields.forEach((f, j) => {
      const at = carry.length + j
      if (isEmpty(cur!.head[at]) && f.when(r)) cur!.head[at] = r[f.i] ?? null
    })
    let pending: { j: number; text: string } | null = null
    for (let j = 0; j < s.columns.length; j++) {
      const v = r[j]
      if (idCols.has(j) || isEmpty(v)) continue
      const n = typeof v === 'number' ? v : /^\s*\d+\.\s*$/.test(text(v)) ? null : toNum(v) // „1.” to Lp., nie kwota
      if (n === null) {
        pending = { j, text: label(v) }
        continue
      }
      if (pending) {
        const sec = sectionAt[pending.j]
        const sn = sectionName(sec)
        add(sn ? `${sn}: ${pending.text}` : pending.text, n)
        const seen = cur.seen.get(sec) ?? []
        seen.push(pending.text)
        cur.seen.set(sec, seen)
        pending = null
      } else {
        const sec = sectionAt[j]
        const seen = cur.seen.get(sec) ?? []
        const range = seen.length ? ` (${seen[0]}${seen.length > 1 ? `–${seen[seen.length - 1]}` : ''})` : ''
        const sn = sectionName(sec) || s.columns[j]
        add(`${sn}: ${L.sum}${range}`, n)
        cur.seen.set(sec, [])
      }
    }
  }
  if (!recs.length) throw new Error('Жоден рядок не відповідає умові початку блоку')
  const columns = [...carry.map(c => c.as), ...fields.map(f => f.as)]
  for (const name of order) columns.push(uniqueName(columns, name))
  const rows = recs.map(rec => [...rec.head, ...order.map(n => (rec.vals.has(n) ? rec.vals.get(n)! : null))])
  return { name: s.name, columns, rows }
}

type LookupStep = Extract<Step, { op: 'lookup' }>

/** Słowa nazwy do dopasowania w opisie: bez wielkości liter, polskich znaków i interpunkcji. */
function words(v: Value | undefined): string[] {
  return norm(v)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(w => w.length >= 2)
}

/**
 * WYSZUKAJ.PIONOWO. Przy match "text" klucz z bieżącej tabeli (np. nazwisko i imię) szukany jest jako słowa
 * w dłuższym tekście drugiej tabeli (np. opis „ZUS pracodawcy – Kowalski Jan”) albo odwrotnie. Gdy pełna nazwa
 * nie pasuje, wystarcza słowo, które ma tylko jedna osoba (np. rzadkie nazwisko). Wiersz drugiej tabeli pasujący
 * do kilku osób nie jest przypisywany nikomu (ostrzeżenie), wiersze bez osoby też są zgłaszane.
 */
function lookupStep(a: Sheet, step: LookupStep, tables: DataTable[], warnings: string[]): Sheet {
  const b = findTable(tables, step.from)
  const ka = step.keys.map(k => resolveColumn(a.columns, k.a))
  const kb = step.keys.map(k => resolveColumn(b.columns, k.b))
  const cb = step.cols.map(c => resolveColumn(b.columns, c))
  const fn = step.fn ?? (step.match === 'text' ? 'sum' : 'first')

  // dla każdego wiersza A: lista pasujących wierszy B
  const hits: Value[][][] = a.rows.map(() => [])
  if (step.match === 'text') {
    const aWords = a.rows.map(r => new Set(ka.flatMap(i => words(r[i]))))
    const owners = new Map<string, number[]>()
    aWords.forEach((ws, i) => ws.forEach(w => owners.set(w, [...(owners.get(w) ?? []), i])))
    // ten sam klucz w kilku wierszach A (np. osoba na dwóch listach) = jedna osoba
    const sameKey = (i: number, j: number) => keyOf(a.rows[i], ka) === keyOf(a.rows[j], ka)
    let ambiguous = 0
    let unused = 0
    for (const r of b.rows) {
      const bw = new Set(kb.flatMap(i => words(r[i])))
      if (!bw.size) continue
      const full: number[] = []
      aWords.forEach((ws, i) => {
        if (!ws.size) return
        const aInB = [...ws].every(w => bw.has(w))
        const bInA = [...bw].every(w => ws.has(w))
        if (aInB || bInA) full.push(i)
      })
      let match = full
      if (!match.length) {
        // słowo, które w tabeli A ma tylko jedna osoba (np. „ZUS Nowak” przy jednym Nowaku)
        const solo = new Set<number>()
        let shared = false
        for (const w of bw) {
          if (w.length < 3) continue
          const o = owners.get(w)
          if (!o) continue
          if (o.every(i => sameKey(i, o[0]))) solo.add(o[0])
          else shared = true
        }
        match = [...solo]
        // „ZUS Kowalski” przy dwóch Kowalskich: nie wiadomo, czyj – zgłoś jako niejednoznaczny
        if (!match.length && shared) {
          ambiguous++
          continue
        }
      }
      // kilka wierszy tej samej osoby – przypisz do pierwszego
      const persons = match.filter((i, n) => match.findIndex(j => sameKey(i, j)) === n)
      if (persons.length === 1) hits[persons[0]].push(r)
      else if (persons.length > 1) ambiguous++
      else unused++
    }
    if (ambiguous) warnings.push(`lookup_ambiguous:${ambiguous}`)
    if (unused) warnings.push(`lookup_unused:${unused}`)
  } else {
    const m = new Map<string, Value[][]>()
    for (const r of b.rows) {
      const k = keyOf(r, kb)
      m.set(k, [...(m.get(k) ?? []), r])
    }
    a.rows.forEach((r, i) => {
      hits[i] = m.get(keyOf(r, ka)) ?? []
    })
  }

  const columns = [...a.columns]
  for (const i of cb) columns.push(uniqueName(columns, b.columns[i]))
  const rows: Value[][] = []
  let missing = 0
  a.rows.forEach((r, n) => {
    const hit = hits[n]
    if (!hit.length) missing++
    if (!hit.length && step.keep_unmatched === false) return
    const vals = cb.map(i => {
      if (!hit.length) return null
      if (fn === 'first') return hit[0][i] ?? null
      const col = hit.map(h => h[i] ?? null)
      return col.some(v => !isEmpty(v) && toNum(v) === null) ? aggregate('join', col) : aggregate('sum', col)
    })
    rows.push([...padRow(r, a.columns.length), ...vals])
  })
  if (missing) warnings.push(`lookup:${missing}`)
  return { ...a, columns, rows }
}

function padRow(r: Value[], n: number): Value[] {
  if (r.length >= n) return r.slice(0, n)
  return [...r, ...Array.from({ length: n - r.length }, () => null)]
}

/** Wykonuje plan na pełnych danych. Rzuca błąd z czytelnym opisem, gdy krok się nie da wykonać. */
export function runPlan(plan: Plan, tables: DataTable[], L: EngineLabels): RunResult {
  const warnings: string[] = []
  tables = [...tables] // „save” dopisuje tabele tylko na czas tego planu
  let sheets: Sheet[] = [clone(findTable(tables, plan.start))]
  plan.steps.forEach((step, n) => {
    try {
      sheets = applyStep(sheets, step, tables, L, warnings)
    } catch (e) {
      throw new Error(`Крок ${n + 1}: ${e instanceof Error ? e.message : String(e)}`)
    }
    const total = sheets.reduce((s, x) => s + x.rows.length, 0)
    if (total > MAX_RESULT_ROWS) throw new Error(`Крок ${n + 1}: результат має понад ${MAX_RESULT_ROWS} рядків`)
  })
  // Nazwy arkuszy: unikalne, maks. 31 znaków (limit Excela)
  const used = new Set<string>()
  for (const s of sheets) {
    const base =
      s.name
        .replace(/[\\/?*[\]:]/g, ' ')
        .trim()
        .slice(0, 28) || L.empty
    let name = base
    let k = 2
    while (used.has(norm(name))) name = `${base.slice(0, 25)} (${k++})`
    used.add(norm(name))
    s.name = name
  }
  return { sheets, stats: statsOf(sheets, L), warnings }
}

function statsOf(sheets: Sheet[], L: EngineLabels): RunResult['stats'] {
  const first = sheets[0]
  const hasTotal = (s: Sheet) => s.totalRow === true
  const rows = sheets.reduce((n, s) => n + s.rows.length - (hasTotal(s) ? 1 : 0), 0)
  const body = (s: Sheet) => (hasTotal(s) ? s.rows.slice(0, -1) : s.rows)
  const sums: { col: string; sum: number }[] = []
  if (first) {
    for (const i of numericColumns({ columns: first.columns, rows: body(first) }).slice(0, 6)) {
      const sum = round2(sheets.reduce((t, s) => t + body(s).reduce((x, r) => x + (toNum(r[i]) ?? 0), 0), 0))
      sums.push({ col: first.columns[i], sum })
    }
  }
  let statuses: Record<string, number> | undefined
  const si = first?.columns.indexOf(L.status) ?? -1
  if (first && si > -1) {
    statuses = {}
    for (const s of sheets) for (const r of body(s)) statuses[text(r[si])] = (statuses[text(r[si])] ?? 0) + 1
  }
  return { rows, sums, statuses }
}

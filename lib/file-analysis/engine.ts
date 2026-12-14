import { compileFormula, resolveColumn } from "./expr";
import type {
  Cond,
  DataTable,
  Plan,
  ResultSheet,
  RunResult,
  Step,
  Value,
} from "./types";
import {
  compareValues,
  isEmpty,
  key,
  norm,
  round2,
  text,
  toDate,
  toNum,
} from "./values";

/** Napisy w wyniku (w języku wersji): statusy porównania, wiersz „Razem”, nazwy kolumn z agregacji. */
export interface EngineLabels {
  total: string;
  status: string;
  onlyA: string;
  onlyB: string;
  different: string;
  same: string;
  diff: string; // „Różnica”
  agg: Record<
    | "sum"
    | "count"
    | "avg"
    | "min"
    | "max"
    | "first"
    | "last"
    | "count_distinct"
    | "join",
    string
  >;
  empty: string; // nazwa grupy/arkusza dla pustej wartości
}

export const MAX_RESULT_ROWS = 300_000;
const MAX_PIVOT_COLS = 200;
const MAX_SHEETS = 200;

type Sheet = ResultSheet;

const clone = (t: {
  name: string;
  columns: string[];
  rows: Value[][];
}): Sheet => ({
  name: t.name,
  columns: [...t.columns],
  rows: t.rows,
});

function findTable(tables: DataTable[], id: string): DataTable {
  const t =
    tables.find((x) => x.id === id) ??
    tables.find((x) => norm(x.name) === norm(id));
  if (!t) throw new Error(`Немає таблиці «${id}»`);
  return t;
}

function condFn(columns: string[], c: Cond): (row: Value[]) => boolean {
  const i = resolveColumn(columns, c.col);
  const raw = c.value;
  // wartość „[Inna kolumna]” = porównanie z inną kolumną tego samego wiersza
  let other = -1;
  if (typeof raw === "string" && /^\[.+\]$/.test(raw)) {
    try {
      other = resolveColumn(columns, raw.slice(1, -1));
    } catch {
      other = -1;
    }
  }
  const val = (row: Value[]): Value =>
    other > -1
      ? (row[other] ?? null)
      : Array.isArray(raw)
        ? null
        : (raw ?? null);
  switch (c.op) {
    case "eq":
      return (row) => key(row[i]) === key(val(row));
    case "neq":
      return (row) => key(row[i]) !== key(val(row));
    case "contains":
      return (row) => norm(row[i]).includes(norm(val(row)));
    case "not_contains":
      return (row) => !norm(row[i]).includes(norm(val(row)));
    case "starts_with":
      return (row) => norm(row[i]).startsWith(norm(val(row)));
    case "ends_with":
      return (row) => norm(row[i]).endsWith(norm(val(row)));
    case "gt":
      return (row) => !isEmpty(row[i]) && compareValues(row[i], val(row)) > 0;
    case "gte":
      return (row) => !isEmpty(row[i]) && compareValues(row[i], val(row)) >= 0;
    case "lt":
      return (row) => !isEmpty(row[i]) && compareValues(row[i], val(row)) < 0;
    case "lte":
      return (row) => !isEmpty(row[i]) && compareValues(row[i], val(row)) <= 0;
    case "empty":
      return (row) => isEmpty(row[i]);
    case "not_empty":
      return (row) => !isEmpty(row[i]);
    case "in": {
      const set = new Set(
        (Array.isArray(raw) ? raw : [raw ?? null]).map((v) => key(v)),
      );
      return (row) => set.has(key(row[i]));
    }
  }
}

function uniqueName(columns: string[], name: string): string {
  if (!columns.includes(name)) return name;
  let k = 2;
  while (columns.includes(`${name} (${k})`)) k++;
  return `${name} (${k})`;
}

function keyOf(row: Value[], idx: number[]): string {
  return idx.map((i) => key(row[i])).join("\u0001");
}

/** Kolumny liczbowe: co najmniej połowa niepustych wartości to liczby (i nie są to daty w tekście). */
export function numericColumns(sheet: {
  columns: string[];
  rows: Value[][];
}): number[] {
  const out: number[] = [];
  const sample =
    sheet.rows.length > 2000 ? sheet.rows.slice(0, 2000) : sheet.rows;
  sheet.columns.forEach((_, i) => {
    let filled = 0;
    let nums = 0;
    for (const r of sample) {
      const v = r[i];
      if (isEmpty(v)) continue;
      filled++;
      if (
        typeof v === "number" ||
        (toNum(v) !== null && !toDate(v as Value, false))
      )
        nums++;
    }
    if (filled && nums / filled >= 0.5) out.push(i);
  });
  return out;
}

function aggregate(fn: keyof EngineLabels["agg"], values: Value[]): Value {
  switch (fn) {
    case "count":
      return values.length;
    case "count_distinct":
      return new Set(values.filter((v) => !isEmpty(v)).map(key)).size;
    case "first":
      return values.find((v) => !isEmpty(v)) ?? null;
    case "last":
      return [...values].reverse().find((v) => !isEmpty(v)) ?? null;
    case "join":
      return [...new Set(values.filter((v) => !isEmpty(v)).map(text))]
        .join(", ")
        .slice(0, 2000);
    default: {
      const nums = values.map(toNum).filter((n): n is number => n !== null);
      if (!nums.length) return fn === "sum" ? 0 : null;
      if (fn === "sum") return round2(nums.reduce((s, n) => s + n, 0));
      if (fn === "avg")
        return round2(nums.reduce((s, n) => s + n, 0) / nums.length);
      if (fn === "min") return Math.min(...nums);
      return Math.max(...nums);
    }
  }
}

function applyStep(
  sheets: Sheet[],
  step: Step,
  tables: DataTable[],
  L: EngineLabels,
  warnings: string[],
): Sheet[] {
  const each = (f: (s: Sheet) => Sheet) => sheets.map(f);
  switch (step.op) {
    case "use":
      return [clone(findTable(tables, step.table))];

    case "header_row":
      return each((s) => {
        const r = step.row - 1;
        const head = s.rows[r];
        if (!head) throw new Error(`Немає рядка ${step.row}`);
        const cols: string[] = [];
        head.forEach((v, i) =>
          cols.push(
            uniqueName(
              cols,
              text(v).trim() || s.columns[i] || `Kolumna ${i + 1}`,
            ),
          ),
        );
        for (let i = head.length; i < s.columns.length; i++)
          cols.push(uniqueName(cols, s.columns[i]));
        return { ...s, columns: cols, rows: s.rows.slice(r + 1) };
      });

    case "filter":
      return each((s) => {
        const all = (step.all ?? []).map((c) => condFn(s.columns, c));
        const any = (step.any ?? []).map((c) => condFn(s.columns, c));
        return {
          ...s,
          rows: s.rows.filter(
            (r) =>
              all.every((f) => f(r)) && (!any.length || any.some((f) => f(r))),
          ),
        };
      });

    case "sort":
      return each((s) => {
        const by = step.by.map((b) => ({
          i: resolveColumn(s.columns, b.col),
          d: b.desc ? -1 : 1,
        }));
        const rows = [...s.rows].sort((a, b) => {
          for (const { i, d } of by) {
            const c = compareValues(a[i], b[i]);
            if (c) return c * d;
          }
          return 0;
        });
        return { ...s, rows };
      });

    case "select":
      return each((s) => {
        const idx = step.cols.map((c) => resolveColumn(s.columns, c));
        return {
          ...s,
          columns: idx.map((i) => s.columns[i]),
          rows: s.rows.map((r) => idx.map((i) => r[i] ?? null)),
        };
      });

    case "rename":
      return each((s) => {
        const columns = [...s.columns];
        for (const { from, to } of step.map)
          columns[resolveColumn(columns, from)] = to;
        return { ...s, columns };
      });

    case "add_column":
      return each((s) => {
        const f = compileFormula(step.expr, s.columns);
        const name = uniqueName(s.columns, step.name);
        return {
          ...s,
          columns: [...s.columns, name],
          rows: s.rows.map((r) => [...padRow(r, s.columns.length), f(r)]),
        };
      });

    case "group":
      return each((s) => {
        const by = step.by.map((c) => resolveColumn(s.columns, c));
        const aggs = step.aggs.map((a) => ({
          fn: a.fn,
          i: a.col ? resolveColumn(s.columns, a.col) : -1,
          name:
            a.as ||
            (a.col
              ? `${L.agg[a.fn]}: ${s.columns[resolveColumn(s.columns, a.col)]}`
              : L.agg[a.fn]),
        }));
        const groups = new Map<string, { head: Value[]; rows: Value[][] }>();
        for (const r of s.rows) {
          const k = keyOf(r, by);
          let g = groups.get(k);
          if (!g) {
            g = { head: by.map((i) => r[i] ?? null), rows: [] };
            groups.set(k, g);
          }
          g.rows.push(r);
        }
        const columns: string[] = by.map((i) => s.columns[i]);
        for (const a of aggs) columns.push(uniqueName(columns, a.name));
        const rows = [...groups.values()].map((g) => [
          ...g.head,
          ...aggs.map((a) =>
            aggregate(
              a.fn,
              a.i < 0 ? g.rows.map(() => 1) : g.rows.map((r) => r[a.i] ?? null),
            ),
          ),
        ]);
        return { ...s, columns, rows };
      });

    case "pivot":
      return each((s) => {
        const rIdx = step.rows.map((c) => resolveColumn(s.columns, c));
        const cIdx = resolveColumn(s.columns, step.cols);
        const vIdx = resolveColumn(s.columns, step.value);
        const fn = step.fn ?? "sum";
        const colKeys = new Map<string, string>();
        for (const r of s.rows) {
          const k = key(r[cIdx]);
          if (!colKeys.has(k)) colKeys.set(k, text(r[cIdx]) || L.empty);
          if (colKeys.size > MAX_PIVOT_COLS)
            throw new Error(`Забагато різних значень у стовпці «${step.cols}»`);
        }
        const order = [...colKeys.entries()].sort((a, b) =>
          compareValues(a[1], b[1]),
        );
        const cells = new Map<
          string,
          { head: Value[]; vals: Map<string, Value[]> }
        >();
        for (const r of s.rows) {
          const rk = keyOf(r, rIdx);
          let e = cells.get(rk);
          if (!e) {
            e = { head: rIdx.map((i) => r[i] ?? null), vals: new Map() };
            cells.set(rk, e);
          }
          const ck = key(r[cIdx]);
          const list = e.vals.get(ck) ?? [];
          list.push(r[vIdx] ?? null);
          e.vals.set(ck, list);
        }
        const columns = [
          ...rIdx.map((i) => s.columns[i]),
          ...order.map(([, label]) => label),
          L.total,
        ];
        const rows = [...cells.values()].map((e) => {
          const parts = order.map(([ck]) =>
            e.vals.has(ck) ? aggregate(fn, e.vals.get(ck)!) : null,
          );
          const all = [...e.vals.values()].flat();
          return [...e.head, ...parts, aggregate(fn, all)];
        });
        return { ...s, columns, rows };
      });

    case "dedupe":
      return each((s) => {
        const idx = step.cols?.length
          ? step.cols.map((c) => resolveColumn(s.columns, c))
          : s.columns.map((_, i) => i);
        const seen = new Set<string>();
        const rows = s.rows.filter((r) => {
          const k = keyOf(r, idx);
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        if (rows.length < s.rows.length)
          warnings.push(`dedupe:${s.rows.length - rows.length}`);
        return { ...s, rows };
      });

    case "compare":
      return each((a) => {
        const b = findTable(tables, step.with);
        const ka = step.keys.map((k) => resolveColumn(a.columns, k.a));
        const kb = step.keys.map((k) => resolveColumn(b.columns, k.b));
        const va = (step.values ?? []).map((v) =>
          resolveColumn(a.columns, v.a),
        );
        const vb = (step.values ?? []).map((v) =>
          resolveColumn(b.columns, v.b),
        );
        const tol = step.tolerance ?? 0.005;
        // Kilka wierszy z tym samym kluczem = suma wartości (np. kilka przelewów dla jednej osoby)
        const index = (rows: Value[][], keys: number[], vals: number[]) => {
          const m = new Map<
            string,
            { head: Value[]; sums: number[]; n: number }
          >();
          for (const r of rows) {
            const k = keyOf(r, keys);
            let e = m.get(k);
            if (!e) {
              e = {
                head: keys.map((i) => r[i] ?? null),
                sums: vals.map(() => 0),
                n: 0,
              };
              m.set(k, e);
            }
            vals.forEach((i, j) => (e!.sums[j] += toNum(r[i]) ?? 0));
            e.n++;
          }
          return m;
        };
        const A = index(a.rows, ka, va);
        const B = index(b.rows, kb, vb);
        const columns = [...ka.map((i) => a.columns[i])];
        (step.values ?? []).forEach((v, j) => {
          const an = a.columns[va[j]];
          const bn = b.columns[vb[j]];
          columns.push(`${an} (A)`, `${bn} (B)`, `${L.diff}: ${an}`);
        });
        columns.push(L.status);
        const rows: Value[][] = [];
        const keys = new Set([...A.keys(), ...B.keys()]);
        for (const k of keys) {
          const ea = A.get(k);
          const eb = B.get(k);
          const head = (ea ?? eb)!.head;
          const vals: Value[] = [];
          let differs = false;
          (step.values ?? []).forEach((_, j) => {
            const x = ea ? round2(ea.sums[j]) : null;
            const y = eb ? round2(eb.sums[j]) : null;
            const d = round2((x ?? 0) - (y ?? 0));
            if (Math.abs(d) > tol) differs = true;
            vals.push(x, y, d);
          });
          const status = !ea
            ? L.onlyB
            : !eb
              ? L.onlyA
              : differs
                ? L.different
                : L.same;
          if (step.show !== "all" && status === L.same) continue;
          rows.push([...head, ...vals, status]);
        }
        return { ...a, columns, rows };
      });

    case "lookup":
      return each((a) => {
        const b = findTable(tables, step.from);
        const ka = step.keys.map((k) => resolveColumn(a.columns, k.a));
        const kb = step.keys.map((k) => resolveColumn(b.columns, k.b));
        const cb = step.cols.map((c) => resolveColumn(b.columns, c));
        const m = new Map<string, Value[]>();
        for (const r of b.rows) {
          const k = keyOf(r, kb);
          if (!m.has(k)) m.set(k, r);
        }
        const columns = [...a.columns];
        for (const i of cb) columns.push(uniqueName(columns, b.columns[i]));
        const rows: Value[][] = [];
        let missing = 0;
        for (const r of a.rows) {
          const hit = m.get(keyOf(r, ka));
          if (!hit) missing++;
          if (!hit && step.keep_unmatched === false) continue;
          rows.push([
            ...padRow(r, a.columns.length),
            ...cb.map((i) => (hit ? (hit[i] ?? null) : null)),
          ]);
        }
        if (missing) warnings.push(`lookup:${missing}`);
        return { ...a, columns, rows };
      });

    case "append":
      return each((a) => {
        const columns = [...a.columns];
        const parts = step.tables.map((id) => findTable(tables, id));
        for (const t of parts)
          for (const c of t.columns)
            if (!columns.some((x) => norm(x) === norm(c))) columns.push(c);
        const map = (t: { columns: string[] }) =>
          t.columns.map((c) => columns.findIndex((x) => norm(x) === norm(c)));
        const place = (r: Value[], m: number[]) => {
          const out: Value[] = columns.map(() => null);
          m.forEach((to, from) => (out[to] = r[from] ?? null));
          return out;
        };
        const ma = map(a);
        const rows = a.rows.map((r) => place(r, ma));
        for (const t of parts) {
          const mt = map(t);
          for (const r of t.rows) rows.push(place(r, mt));
        }
        return { ...a, columns, rows };
      });

    case "split": {
      const out: Sheet[] = [];
      for (const s of sheets) {
        const i = resolveColumn(s.columns, step.by);
        const parts = new Map<string, Sheet>();
        for (const r of s.rows) {
          const k = key(r[i]);
          let p = parts.get(k);
          if (!p) {
            if (parts.size >= MAX_SHEETS)
              throw new Error(
                `Забагато різних значень у стовпці «${step.by}» (макс. ${MAX_SHEETS} аркушів)`,
              );
            p = {
              name: text(r[i]).trim() || L.empty,
              columns: s.columns,
              rows: [],
            };
            parts.set(k, p);
          }
          p.rows.push(r);
        }
        out.push(
          ...[...parts.values()].sort((x, y) => compareValues(x.name, y.name)),
        );
      }
      return out;
    }

    case "total":
      return each((s) => {
        const idx = step.cols?.length
          ? step.cols.map((c) => resolveColumn(s.columns, c))
          : numericColumns(s);
        const row: Value[] = s.columns.map(() => null);
        for (const i of idx)
          row[i] = round2(
            s.rows.reduce((sum, r) => sum + (toNum(r[i]) ?? 0), 0),
          );
        const labelAt = s.columns.findIndex((_, i) => !idx.includes(i));
        row[labelAt > -1 ? labelAt : 0] = L.total;
        return { ...s, rows: [...s.rows, row], totalRow: true };
      });

    case "limit":
      return each((s) => ({ ...s, rows: s.rows.slice(0, step.n) }));
  }
}

function padRow(r: Value[], n: number): Value[] {
  if (r.length >= n) return r.slice(0, n);
  return [...r, ...Array.from({ length: n - r.length }, () => null)];
}

/** Wykonuje plan na pełnych danych. Rzuca błąd z czytelnym opisem, gdy krok się nie da wykonać. */
export function runPlan(
  plan: Plan,
  tables: DataTable[],
  L: EngineLabels,
): RunResult {
  const warnings: string[] = [];
  let sheets: Sheet[] = [clone(findTable(tables, plan.start))];
  plan.steps.forEach((step, n) => {
    try {
      sheets = applyStep(sheets, step, tables, L, warnings);
    } catch (e) {
      throw new Error(
        `Крок ${n + 1}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
    const total = sheets.reduce((s, x) => s + x.rows.length, 0);
    if (total > MAX_RESULT_ROWS)
      throw new Error(
        `Крок ${n + 1}: результат має понад ${MAX_RESULT_ROWS} рядків`,
      );
  });
  // Nazwy arkuszy: unikalne, maks. 31 znaków (limit Excela)
  const used = new Set<string>();
  for (const s of sheets) {
    const base =
      s.name
        .replace(/[\\/?*[\]:]/g, " ")
        .trim()
        .slice(0, 28) || L.empty;
    let name = base;
    let k = 2;
    while (used.has(norm(name))) name = `${base.slice(0, 25)} (${k++})`;
    used.add(norm(name));
    s.name = name;
  }
  return { sheets, stats: statsOf(sheets, L), warnings };
}

function statsOf(sheets: Sheet[], L: EngineLabels): RunResult["stats"] {
  const first = sheets[0];
  const hasTotal = (s: Sheet) => s.totalRow === true;
  const rows = sheets.reduce(
    (n, s) => n + s.rows.length - (hasTotal(s) ? 1 : 0),
    0,
  );
  const body = (s: Sheet) => (hasTotal(s) ? s.rows.slice(0, -1) : s.rows);
  const sums: { col: string; sum: number }[] = [];
  if (first) {
    for (const i of numericColumns({
      columns: first.columns,
      rows: body(first),
    }).slice(0, 6)) {
      const sum = round2(
        sheets.reduce(
          (t, s) => t + body(s).reduce((x, r) => x + (toNum(r[i]) ?? 0), 0),
          0,
        ),
      );
      sums.push({ col: first.columns[i], sum });
    }
  }
  let statuses: Record<string, number> | undefined;
  const si = first?.columns.indexOf(L.status) ?? -1;
  if (first && si > -1) {
    statuses = {};
    for (const s of sheets)
      for (const r of body(s))
        statuses[text(r[si])] = (statuses[text(r[si])] ?? 0) + 1;
  }
  return { rows, sums, statuses };
}

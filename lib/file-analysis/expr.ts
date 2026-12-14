import type { Value } from "./types";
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

/**
 * Bezpieczne formuły do kolumn liczonych (bez eval): [Kolumna], liczby, "tekst",
 * + - * / & (łączenie tekstu), = <> < <= > >=, AND/OR/NOT oraz funkcje z listy FUNCS.
 * Formuła kompiluje się raz do funkcji wywoływanej dla każdego wiersza.
 */

type Row = Value[];
type Fn = (row: Row) => Value;

type Tok =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "col"; v: string }
  | { t: "id"; v: string }
  | { t: "op"; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "[") {
      const j = src.indexOf("]", i);
      if (j < 0) throw new Error("Бракує «]» у назві стовпця");
      out.push({ t: "col", v: src.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let s = "";
      while (j < src.length && src[j] !== c) s += src[j++];
      if (j >= src.length) throw new Error("Бракує закривальних лапок");
      out.push({ t: "str", v: s });
      i = j + 1;
      continue;
    }
    const num = src.slice(i).match(/^\d+(\.\d+)?/);
    if (num) {
      out.push({ t: "num", v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const id = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if (id) {
      out.push({ t: "id", v: id[0].toUpperCase() });
      i += id[0].length;
      continue;
    }
    const op = src.slice(i).match(/^(<=|>=|<>|!=|==|&&|\|\||[-+*/&=<>(),!])/);
    if (op) {
      out.push({ t: "op", v: op[0] });
      i += op[0].length;
      continue;
    }
    throw new Error(`Невідомий знак у формулі: ${c}`);
  }
  return out;
}

const truthy = (v: Value): boolean => {
  if (typeof v === "boolean") return v;
  if (v === null || v === "") return false;
  const n = toNum(v);
  if (n !== null) return n !== 0;
  return true;
};
const num0 = (v: Value) => toNum(v) ?? 0;

const FUNCS: Record<string, (args: Value[]) => Value> = {
  ABS: ([a]) => (toNum(a) === null ? null : Math.abs(num0(a))),
  ROUND: ([a, d]) => {
    const n = toNum(a);
    if (n === null) return null;
    const p = 10 ** Math.max(0, Math.min(6, Math.round(num0(d ?? 2))));
    return Math.round((n + Number.EPSILON) * p) / p;
  },
  SUM: (args) => round2(args.reduce<number>((s, a) => s + num0(a), 0)),
  MIN: (args) => {
    const ns = args.map(toNum).filter((n): n is number => n !== null);
    return ns.length ? Math.min(...ns) : null;
  },
  MAX: (args) => {
    const ns = args.map(toNum).filter((n): n is number => n !== null);
    return ns.length ? Math.max(...ns) : null;
  },
  NUM: ([a]) => toNum(a),
  CONTAINS: ([a, b]) => norm(a).includes(norm(b)),
  STARTS: ([a, b]) => norm(a).startsWith(norm(b)),
  ENDS: ([a, b]) => norm(a).endsWith(norm(b)),
  LEFT: ([a, n]) => text(a).slice(0, Math.max(0, num0(n ?? 1))),
  RIGHT: ([a, n]) => {
    const s = text(a);
    const k = Math.max(0, num0(n ?? 1));
    return k ? s.slice(-k) : "";
  },
  MID: ([a, st, n]) => {
    const s = text(a);
    const from = Math.max(0, num0(st) - 1);
    return s.slice(from, from + Math.max(0, num0(n ?? s.length)));
  },
  UPPER: ([a]) => text(a).toLocaleUpperCase("pl"),
  LOWER: ([a]) => text(a).toLocaleLowerCase("pl"),
  TRIM: ([a]) => text(a).replace(/\s+/g, " ").trim(),
  LEN: ([a]) => text(a).length,
  CONCAT: (args) => args.map(text).join(""),
  REPLACE: ([a, b, c]) => text(a).split(text(b)).join(text(c)),
  TEXT: ([a]) => text(a),
  ISEMPTY: ([a]) => isEmpty(a),
  IFEMPTY: ([a, b]) => (isEmpty(a) ? (b ?? null) : a),
  COALESCE: (args) => args.find((a) => !isEmpty(a)) ?? null,
  DATE: ([a]) => toDate(a),
  YEAR: ([a]) => {
    const d = toDate(a);
    return d ? Number(d.slice(0, 4)) : null;
  },
  MONTH: ([a]) => {
    const d = toDate(a);
    return d ? Number(d.slice(5, 7)) : null;
  },
  DAY: ([a]) => {
    const d = toDate(a);
    return d ? Number(d.slice(8, 10)) : null;
  },
  /** „2026-01” – do grupowania po miesiącach */
  YEARMONTH: ([a]) => {
    const d = toDate(a);
    return d ? d.slice(0, 7) : null;
  },
  NOT: ([a]) => !truthy(a),
};
export const FORMULA_FUNCTIONS = ["IF", "AND", "OR", ...Object.keys(FUNCS)];

/** Odszukanie kolumny po nazwie: dokładnie, potem bez wielkości liter i polskich znaków. */
export function resolveColumn(columns: string[], name: string): number {
  const exact = columns.indexOf(name);
  if (exact > -1) return exact;
  const n = norm(name);
  const i = columns.findIndex((c) => norm(c) === n);
  if (i > -1) return i;
  // litera kolumny Excela („H”) – gdy plik nie miał nagłówków
  if (/^[A-Z]{1,2}$/.test(name)) {
    const j = columns.findIndex((c) => c === name || c.startsWith(`${name} `));
    if (j > -1) return j;
  }
  throw new Error(`Немає стовпця «${name}»`);
}

export function compileFormula(src: string, columns: string[]): Fn {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === "op" && peek()!.v === v;
  const isId = (v: string) => peek()?.t === "id" && peek()!.v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new Error(`У формулі бракує «${v}»`);
    p++;
  };

  function parseOr(): Fn {
    let left = parseAnd();
    while (isOp("||") || isId("OR")) {
      p++;
      const l = left;
      const r = parseAnd();
      left = (row) => truthy(l(row)) || truthy(r(row));
    }
    return left;
  }
  function parseAnd(): Fn {
    let left = parseCmp();
    while (isOp("&&") || isId("AND")) {
      p++;
      const l = left;
      const r = parseCmp();
      left = (row) => truthy(l(row)) && truthy(r(row));
    }
    return left;
  }
  function parseCmp(): Fn {
    const left = parseAdd();
    const t = peek();
    if (
      t?.t === "op" &&
      ["=", "==", "<>", "!=", "<", "<=", ">", ">="].includes(t.v)
    ) {
      p++;
      const right = parseAdd();
      const op = t.v;
      return (row) => {
        const a = left(row);
        const b = right(row);
        if (op === "=" || op === "==") return key(a) === key(b);
        if (op === "<>" || op === "!=") return key(a) !== key(b);
        const c = compareValues(a, b);
        return op === "<"
          ? c < 0
          : op === "<="
            ? c <= 0
            : op === ">"
              ? c > 0
              : c >= 0;
      };
    }
    return left;
  }
  function parseAdd(): Fn {
    let left = parseMul();
    while (isOp("+") || isOp("-") || isOp("&")) {
      const op = toks[p++].v;
      const l = left;
      const r = parseMul();
      left =
        op === "&"
          ? (row) => text(l(row)) + text(r(row))
          : op === "+"
            ? (row) => round6(num0(l(row)) + num0(r(row)))
            : (row) => round6(num0(l(row)) - num0(r(row)));
    }
    return left;
  }
  function parseMul(): Fn {
    let left = parseUnary();
    while (isOp("*") || isOp("/")) {
      const op = toks[p++].v;
      const l = left;
      const r = parseUnary();
      left =
        op === "*"
          ? (row) => round6(num0(l(row)) * num0(r(row)))
          : (row) => {
              const d = num0(r(row));
              return d === 0 ? null : round6(num0(l(row)) / d);
            };
    }
    return left;
  }
  function parseUnary(): Fn {
    if (isOp("-")) {
      p++;
      const f = parseUnary();
      return (row) => -num0(f(row));
    }
    if (isOp("!") || isId("NOT")) {
      // NOT(...) jako funkcja też działa
      if (isId("NOT") && toks[p + 1]?.t === "op" && toks[p + 1].v === "(")
        return parsePrimary();
      p++;
      const f = parseUnary();
      return (row) => !truthy(f(row));
    }
    return parsePrimary();
  }
  function parseArgs(): Fn[] {
    expect("(");
    const args: Fn[] = [];
    if (!isOp(")")) {
      args.push(parseOr());
      while (isOp(",")) {
        p++;
        args.push(parseOr());
      }
    }
    expect(")");
    return args;
  }
  function parsePrimary(): Fn {
    const t = peek();
    if (!t) throw new Error("Формула неповна");
    p++;
    if (t.t === "num") return () => t.v;
    if (t.t === "str") return () => t.v;
    if (t.t === "col") {
      const i = resolveColumn(columns, t.v);
      return (row) => row[i] ?? null;
    }
    if (t.t === "op" && t.v === "(") {
      const f = parseOr();
      expect(")");
      return f;
    }
    if (t.t === "id") {
      if (t.v === "TRUE") return () => true;
      if (t.v === "FALSE") return () => false;
      if (t.v === "NULL") return () => null;
      const args = isOp("(") ? parseArgs() : null;
      if (!args)
        throw new Error(
          `Невідоме слово у формулі: ${t.v} (назви стовпців пишіть у [дужках])`,
        );
      if (t.v === "IF") {
        const [c, a, b] = args;
        if (!c || !a) throw new Error("IF потребує умови і значення");
        return (row) => (truthy(c(row)) ? a(row) : b ? b(row) : null);
      }
      if (t.v === "AND") return (row) => args.every((a) => truthy(a(row)));
      if (t.v === "OR") return (row) => args.some((a) => truthy(a(row)));
      const fn = FUNCS[t.v];
      if (!fn) throw new Error(`Невідома функція: ${t.v}`);
      return (row) => fn(args.map((a) => a(row)));
    }
    throw new Error(`Неочікуваний знак у формулі: ${t.v}`);
  }

  const f = parseOr();
  if (p < toks.length) throw new Error("Формула має зайві елементи");
  return f;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

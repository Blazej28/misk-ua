import { describe, expect, test } from "vitest";
import { compileFormula } from "@/lib/file-analysis/expr";
import { runPlan } from "@/lib/file-analysis/engine";
import { briefOf, detectHeader, tableFromRows } from "@/lib/file-analysis/read";
import { resultToCsv, resultToXlsx } from "@/lib/file-analysis/export";
import { FA_INTENT, FA_LABELS } from "@/lib/file-analysis/texts";
import {
  planSchema,
  type DataTable,
  type Plan,
} from "@/lib/file-analysis/types";
import { toDate, toNum } from "@/lib/file-analysis/values";
import { readXlsxSheets } from "@/lib/import/xlsx";
import { normalizeSearchText } from "@/lib/search-text";

// Wyłącznie dane fikcyjne (układ jak wydruk konta rozrachunkowego z programu FK, bez nagłówków)
const ledger: unknown[][] = [
  ["Zapisy księgowe"],
  [
    "1 B",
    "PŁACE/1",
    "1.01.2026",
    "L/01",
    "231-1-KOWALSKI",
    "KOWALSKI",
    "404-1",
    null,
    5000,
    "ID1",
    "Lista płac",
    "N",
  ],
  [
    "1 B",
    "PŁACE/1",
    "1.01.2026",
    "L/01",
    "231-1-KOWALSKI",
    "KOWALSKI",
    null,
    1200,
    null,
    "ID1",
    "Potrącenia",
    "N",
  ],
  [
    "2 B",
    "BANK/1",
    "8.01.2026",
    "WB/1",
    "231-1-KOWALSKI",
    "KOWALSKI",
    null,
    3800,
    null,
    "ID2",
    "wynagrodzenie",
    "N",
  ],
  [
    "3 B",
    "PŁACE/2",
    "1.02.2026",
    "L/02",
    "231-1-NOWAK",
    "NOWAK",
    "404-1",
    null,
    4000,
    "ID3",
    "Lista płac",
    "N",
  ],
  [
    "3 B",
    "PŁACE/2",
    "1.02.2026",
    "L/02",
    "231-1-NOWAK",
    "NOWAK",
    null,
    900,
    null,
    "ID3",
    "Potrącenia",
    "N",
  ],
  [
    "4 B",
    "BANK/2",
    "9.02.2026",
    "WB/2",
    "231-1-NOWAK",
    "NOWAK",
    null,
    3000,
    null,
    "ID4",
    "wynagrodzenie",
    "N",
  ],
];

const invoicesA: unknown[][] = [
  ["Nr faktury", "Kontrahent", "Kwota", "Data"],
  ["FV/1", "Alfa", "1 230,00", "2026-01-05"],
  ["FV/2", "Beta", 500, "2026-01-07"],
  ["FV/3", "Gamma", 99.99, "2026-02-01"],
];
const invoicesB: unknown[][] = [
  ["numer", "kwota brutto"],
  ["FV/1", 1230],
  ["FV/2", 450],
  ["FV/4", 10],
];

function tables(): DataTable[] {
  return [
    tableFromRows("T1", "konto.xlsx", ledger)!,
    tableFromRows("T2", "a.xlsx", invoicesA)!,
    tableFromRows("T3", "b.csv", invoicesB)!,
  ];
}
const plan = (start: string, steps: Plan["steps"]): Plan => ({
  start,
  steps,
  explanation: "",
  title: "t",
});

describe("values", () => {
  test("liczby w polskim i angielskim zapisie", () => {
    expect(toNum("1 234,56")).toBe(1234.56);
    expect(toNum("1.234,56")).toBe(1234.56);
    expect(toNum("1,234.56")).toBe(1234.56);
    expect(toNum("(100)")).toBe(-100);
    expect(toNum("12,5 zł")).toBe(12.5);
    expect(toNum("FV/1")).toBeNull();
  });
  test("daty", () => {
    expect(toDate("1.01.2026")).toBe("2026-01-01");
    expect(toDate(46023)).toBe("2026-01-01");
    expect(toDate("2026-02-03")).toBe("2026-02-03");
  });
});

describe("odczyt", () => {
  test("nagłówek wykryty, wiersz tytułowy pominięty, brak nagłówka = litery", () => {
    const [t1, t2] = tables();
    expect(t1.columns.slice(0, 3)).toEqual(["A", "B", "C"]);
    expect(t1.rows).toHaveLength(6);
    expect(t2.columns).toEqual(["Nr faktury", "Kontrahent", "Kwota", "Data"]);
    expect(
      detectHeader([
        ["a", "b"],
        ["x", 1],
      ]),
    ).toBe(0);
  });
  test("opis dla AI ma typy i próbkę", () => {
    const b = briefOf(tables()[1]);
    expect(b.columns.map((c) => c.type)).toEqual([
      "tekst",
      "tekst",
      "liczba",
      "data",
    ]);
    expect(b.sample).toHaveLength(3);
  });
});

describe("formuły", () => {
  test("IF, STARTS, działania, łączenie", () => {
    const f = compileFormula('IF(STARTS([B], "płace"), [I] - [H], 0)', [
      "B",
      "H",
      "I",
    ]);
    expect(f(["PŁACE/1", 100, 300])).toBe(200);
    expect(f(["BANK/1", 100, 300])).toBe(0);
    expect(
      compileFormula('[a] & "-" & YEARMONTH([d])', ["a", "d"])([
        "x",
        "5.03.2026",
      ]),
    ).toBe("x-2026-03");
    expect(() => compileFormula("[nie ma]", ["a"])).toThrow();
    expect(() => compileFormula('eval("x")', ["a"])).toThrow();
  });
});

describe("silnik", () => {
  test("saldo konta per osoba (listy płac vs wypłaty)", () => {
    const r = runPlan(
      plan("T1", [
        {
          op: "group",
          by: ["F"],
          aggs: [
            { col: "H", fn: "sum", as: "Wn" },
            { col: "I", fn: "sum", as: "Ma" },
          ],
        },
        { op: "add_column", name: "Saldo", expr: "[Ma] - [Wn]" },
        { op: "filter", all: [{ col: "Saldo", op: "neq", value: 0 }] },
        { op: "total" },
      ]),
      tables(),
      FA_LABELS,
    );
    const s = r.sheets[0];
    expect(s.columns).toEqual(["F", "Wn", "Ma", "Saldo"]);
    expect(s.rows).toEqual([
      ["NOWAK", 3900, 4000, 100],
      [FA_LABELS.total, 3900, 4000, 100],
    ]);
    expect(r.stats.rows).toBe(1);
  });

  test("porównanie dwóch plików", () => {
    const r = runPlan(
      plan("T2", [
        {
          op: "compare",
          with: "T3",
          keys: [{ a: "Nr faktury", b: "numer" }],
          values: [{ a: "Kwota", b: "kwota brutto" }],
        },
      ]),
      tables(),
      FA_LABELS,
    );
    const rows = r.sheets[0].rows;
    expect(rows.map((x) => [x[0], x.at(-1)])).toEqual([
      ["FV/2", FA_LABELS.different],
      ["FV/3", FA_LABELS.onlyA],
      ["FV/4", FA_LABELS.onlyB],
    ]);
    expect(rows[0].slice(1, 4)).toEqual([500, 450, 50]);
    expect(r.stats.statuses).toEqual({
      [FA_LABELS.different]: 1,
      [FA_LABELS.onlyA]: 1,
      [FA_LABELS.onlyB]: 1,
    });
  });

  test("tabela przestawna, podział, sortowanie, lookup, append, dedupe", () => {
    const t = tables();
    const pv = runPlan(
      plan("T2", [
        { op: "add_column", name: "Miesiąc", expr: "YEARMONTH([Data])" },
        { op: "pivot", rows: ["Kontrahent"], cols: "Miesiąc", value: "Kwota" },
      ]),
      t,
      FA_LABELS,
    ).sheets[0];
    expect(pv.columns).toEqual([
      "Kontrahent",
      "2026-01",
      "2026-02",
      FA_LABELS.total,
    ]);
    expect(pv.rows[0]).toEqual(["Alfa", 1230, null, 1230]);

    const sp = runPlan(
      plan("T2", [{ op: "split", by: "Kontrahent" }]),
      t,
      FA_LABELS,
    );
    expect(sp.sheets.map((s) => s.name)).toEqual(["Alfa", "Beta", "Gamma"]);

    const so = runPlan(
      plan("T2", [{ op: "sort", by: [{ col: "Kwota", desc: true }] }]),
      t,
      FA_LABELS,
    ).sheets[0];
    expect(so.rows.map((r) => r[0])).toEqual(["FV/1", "FV/2", "FV/3"]);

    const lk = runPlan(
      plan("T2", [
        {
          op: "lookup",
          from: "T3",
          keys: [{ a: "Nr faktury", b: "numer" }],
          cols: ["kwota brutto"],
        },
      ]),
      t,
      FA_LABELS,
    );
    expect(lk.sheets[0].rows.map((r) => r[4])).toEqual([1230, 450, null]);
    expect(lk.warnings).toEqual(["lookup:1"]);

    const ap = runPlan(
      plan("T2", [
        { op: "rename", map: [{ from: "Nr faktury", to: "numer" }] },
        { op: "append", tables: ["T3"] },
        { op: "dedupe", cols: ["numer"] },
      ]),
      t,
      FA_LABELS,
    ).sheets[0];
    expect(ap.rows.map((r) => r[0])).toEqual(["FV/1", "FV/2", "FV/3", "FV/4"]);
  });

  test("zła kolumna = czytelny błąd z numerem kroku", () => {
    expect(() =>
      runPlan(
        plan("T2", [{ op: "sort", by: [{ col: "Brak" }] }]),
        tables(),
        FA_LABELS,
      ),
    ).toThrow(/Крок 1: Немає стовпця «Brak»/);
  });
});

describe("eksport", () => {
  test("Excel z kilkoma arkuszami da się odczytać z powrotem, CSV ma średniki i przecinek", () => {
    const r = runPlan(
      plan("T2", [{ op: "split", by: "Kontrahent" }]),
      tables(),
      FA_LABELS,
    );
    const back = readXlsxSheets(resultToXlsx(r.sheets));
    expect(back.map((s) => s.name)).toEqual(["Alfa", "Beta", "Gamma"]);
    expect(back[2].rows[1]).toEqual(["FV/3", "Gamma", 99.99, "2026-02-01"]);
    const csv = new TextDecoder().decode(resultToCsv([r.sheets[2]]));
    expect(csv).toContain("Nr faktury;Kontrahent;Kwota;Data");
    expect(csv).toContain("FV/3;Gamma;99,99;2026-02-01");
  });
});

describe("plan i czat", () => {
  test("schemat planu przyjmuje typowy plan", () => {
    expect(
      planSchema.safeParse({
        start: "T1",
        steps: [
          { op: "total" },
          { op: "rename", map: [{ from: "a", to: "b" }] },
        ],
        explanation: "x",
        title: "y",
        question: null,
        format: "xlsx",
      }).success,
    ).toBe(true);
  });
  test("polecenia do arkusza w czacie", () => {
    expect(
      FA_INTENT.test(
        normalizeSearchText("Porównaj te listy i wyciągnij różnice"),
      ),
    ).toBe(true);
    expect(
      FA_INTENT.test(
        normalizeSearchText("Порівняй ці відомості й покажи різницю"),
      ),
    ).toBe(true);
    expect(FA_INTENT.test(normalizeSearchText("to faktura za prąd"))).toBe(
      false,
    );
  });
});

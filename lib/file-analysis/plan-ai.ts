import { Output } from "ai";
import { generateText } from "@/lib/ai/private";
import { recordAiTokens } from "@/lib/billing/usage";
import { FORMULA_FUNCTIONS } from "./expr";
import { FA_ACCOUNTING_HINT, FA_LANG } from "./texts";
import { planSchema, type Plan, type TableBrief } from "./types";

/**
 * Plan operacji na plikach od AI. Model widzi tylko opis tabel (nazwy kolumn, typy, liczba wierszy,
 * kilkanaście przykładowych wierszy) – koszt nie rośnie z wielkością pliku. Obliczenia robi engine.ts.
 */

const MODELS = [
  process.env.FILE_ANALYSIS_AI_MODEL,
  "anthropic/claude-sonnet-5.5",
  "anthropic/claude-haiku-5.5",
].filter((m): m is string => !!m);

/** Łączny limit komórek przykładowych wysyłanych do modelu (wiele plików = mniej wierszy na plik). */
const MAX_SAMPLE_CELLS = 4000;

export function trimBriefs(briefs: TableBrief[]): TableBrief[] {
  const cells = briefs.reduce(
    (n, b) => n + b.sample.length * b.columns.length,
    0,
  );
  if (cells <= MAX_SAMPLE_CELLS) return briefs;
  const ratio = MAX_SAMPLE_CELLS / cells;
  return briefs.map((b) => ({
    ...b,
    sample: b.sample.slice(0, Math.max(3, Math.floor(b.sample.length * ratio))),
  }));
}

const SYSTEM = `Jesteś MiSKĄ, asystentką księgowej (wersja programu dla kraju: Ukraina). Użytkownik wgrał tabele (z Excela/CSV) i pisze, co z nimi zrobić.
Nie liczysz sama – układasz PLAN kroków, które program wykona na pełnych danych. Odpowiadasz wyłącznie obiektem planu.

Kroki (pole "op"):
- use {table} – dalej pracuj na innej tabeli
- header_row {row} – gdy nagłówki są w danych: wiersz nr "row" (licząc od 1 w danych) staje się nagłówkiem
- filter {all?:[warunki], any?:[warunki]} – warunek {col, op, value}; op: eq, neq, contains, not_contains, starts_with, ends_with, gt, gte, lt, lte, empty, not_empty, in (value = lista). value "[Kolumna]" porównuje z inną kolumną. Tekst porównywany bez wielkości liter i polskich znaków; liczby jak liczby.
- sort {by:[{col, desc?}]}
- select {cols} – zostaw (i ustaw w tej kolejności) tylko te kolumny
- rename {map:[{from,to}]}
- add_column {name, expr} – formuła: [Kolumna], liczby, "tekst", + - * /, & (łączenie tekstu), = <> < <= > >=, AND, OR, NOT. Funkcje: ${FORMULA_FUNCTIONS.join(", ")}. IF(warunek; tak; nie) pisz z przecinkami: IF(a, b, c). YEARMONTH([Data]) daje „2026-01”. Puste komórki w działaniach = 0.
- group {by:[kolumny], aggs:[{col?, fn, as?}]} – fn: sum, count, avg, min, max, first, last, count_distinct, join
- pivot {rows:[kolumny], cols, value, fn?} – tabela przestawna (wartości kolumny "cols" stają się kolumnami, na końcu kolumna z sumą)
- dedupe {cols?} – usuń powtórzenia (po wskazanych kolumnach albo całych wierszach)
- compare {with, keys:[{a,b}], values?:[{a,b}], show?: "differences"|"all", tolerance?} – porównaj bieżącą tabelę (A) z tabelą "with" (B) po kluczu. Kilka wierszy z tym samym kluczem jest sumowanych. Wynik: kolumny klucza, dla każdej wartości „(A)”, „(B)” i różnica, oraz kolumna Status (tylko w A / tylko w B / różnica / zgodne). Domyślnie pokazuje tylko niezgodne.
- lookup {from, keys:[{a,b}], cols, keep_unmatched?} – dociągnij kolumny z innej tabeli (jak WYSZUKAJ.PIONOWO)
- append {tables} – dopisz pod spodem wiersze innych tabel (kolumny łączone po nazwie)
- split {by} – podziel na osobne arkusze wg wartości kolumny (na końcu planu)
- total {cols?} – wiersz RAZEM z sumami (na końcu planu, po sortowaniu)
- limit {n}

Zasady:
- Nazwy kolumn i id tabel przepisuj DOKŁADNIE z opisu. Tabele bez nagłówków mają kolumny A, B, C… – rozpoznaj ich znaczenie z przykładów; w wyniku nadaj czytelne nazwy (rename albo "as" w group).
- Kolumny liczone z grup nazywaj przez "as", a potem używaj tych nazw w kolejnych krokach.
- ${FA_ACCOUNTING_HINT}
- Gdy wynik zawiera kwoty, zwykle na końcu dodaj total. Wynik ma być gotowy do wysłania klientowi: czytelne nazwy kolumn, sensowne sortowanie, bez zbędnych kolumn technicznych.
- Gdy polecenia nie da się wykonać tymi krokami albo jest niejasne tak, że wynik byłby zgadywaniem – ustaw "question" (krótkie pytanie) i zostaw "steps" puste. Drobne niejasności rozstrzygnij sama i napisz to w "explanation".
- "explanation": 1–3 zdania prostym językiem (${FA_LANG}), co zrobisz i jakie założenia przyjęłaś. Nie podawaj wyników liczbowych – policzy je program.
- "title": krótka nazwa wyniku (${FA_LANG}), np. „Różnice listy płac i wypłat”.
- "format": "pdf", gdy użytkownik prosi o PDF/wydruk; "csv", gdy o CSV; w pozostałych "xlsx".
- Odpowiadaj w języku: ${FA_LANG}.`;

function describe(briefs: TableBrief[]): string {
  return briefs
    .map((b) => {
      const cols = b.columns.map((c) => `${c.name} (${c.type})`).join(" | ");
      const sample = b.sample
        .map((r, i) => `${i + 1}: ${JSON.stringify(r)}`)
        .join("\n");
      return `### Tabela ${b.id}: „${b.name}”, ${b.rowCount} wierszy\nKolumny: ${cols}\nPrzykładowe wiersze (kolejność kolumn jak wyżej):\n${sample}`;
    })
    .join("\n\n");
}

export interface PlanRequest {
  briefs: TableBrief[];
  instruction: string;
  /** poprzedni plan, gdy użytkownik poprawia wynik albo program zgłosił błąd */
  previous?: Plan | null;
  error?: string | null;
}

export async function planWithAi(
  req: PlanRequest,
  who: { companyId: string; userId: string },
): Promise<Plan> {
  const briefs = trimBriefs(req.briefs);
  let prompt = `${describe(briefs)}\n\n## Polecenie użytkownika\n${req.instruction}`;
  if (req.previous)
    prompt += `\n\n## Poprzedni plan (zmień go zgodnie z poleceniem, zachowaj to, czego polecenie nie dotyczy)\n${JSON.stringify(req.previous)}`;
  if (req.error)
    prompt += `\n\n## Program nie mógł wykonać poprzedniego planu\nBłąd: ${req.error}\nPopraw plan (sprawdź nazwy kolumn i tabel).`;

  let lastError: unknown = null;
  for (const model of MODELS) {
    try {
      const { output, usage } = await generateText({
        model,
        abortSignal: AbortSignal.timeout(50_000),
        maxOutputTokens: 3000,
        system: SYSTEM,
        prompt,
        output: Output.object({ schema: planSchema }),
      });
      await recordAiTokens({
        companyId: who.companyId,
        userId: who.userId,
        source: "file_analysis",
        model,
        usage,
      });
      return output;
    } catch (e) {
      lastError = e;
      console.error(
        "[file-analysis] plan",
        model,
        e instanceof Error ? e.message.slice(0, 300) : e,
      );
    }
  }
  throw lastError instanceof Error ? lastError : new Error("AI error");
}
